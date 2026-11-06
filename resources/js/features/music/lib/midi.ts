import type { Note, SongContent, Track } from './song';
import { tempoSteps } from './tempo';

// Songs as Standard MIDI Files, out and in -- what every other music app
// opens. Out: a first track of the tempo (its changes too) and beats to a
// bar, then a track a drum or instrument track, each on its own channel
// with the General MIDI sound nearest its instrument, drums on channel 10.
// In: each track's notes, drums those on channel 10, its instrument the
// nearest of ours to its sound, the tempo and beats the file's first.

const PPQ = 480;

/** Our instruments' nearest General MIDI sounds (programs from 0). */
const PROGRAMS: Record<string, number> = {
    piano: 0,
    'fm-piano': 2,
    keys: 4,
    bell: 14,
    guitar: 25,
    jazzguitar: 26,
    eguitar: 27,
    overdrive: 29,
    rockguitar: 30,
    ebass: 33,
    bass: 38,
    violin: 40,
    cello: 42,
    contrabass: 43,
    pluck: 45,
    harp: 46,
    timpani: 47,
    strings: 48,
    choir: 52,
    trumpet: 56,
    horn: 60,
    flute: 73,
    lead: 81,
    pad: 89,
};

/** Each General MIDI family's nearest instrument of ours. */
function instrumentOf(program: number): string {
    const exact = Object.entries(PROGRAMS).find(([, n]) => n === program);

    if (exact) {
        return exact[0];
    }

    const family = Math.floor(program / 8);

    return (
        [
            'piano',
            'bell',
            'keys',
            'guitar',
            'ebass',
            'strings',
            'strings',
            'trumpet',
            'horn',
            'flute',
            'lead',
            'pad',
            'pad',
            'pluck',
            'timpani',
            'bell',
        ][family] ?? 'piano'
    );
}

// ------------------------------------------------------------------ Out

const variable = (value: number): number[] => {
    const bytes = [value & 0x7f];

    while ((value >>= 7)) {
        bytes.unshift((value & 0x7f) | 0x80);
    }

    return bytes;
};

const text = (words: string) => [...new TextEncoder().encode(words)];

function chunk(type: string, data: number[]): number[] {
    const n = data.length;

    return [
        ...text(type),
        (n >>> 24) & 255,
        (n >>> 16) & 255,
        (n >>> 8) & 255,
        n & 255,
        ...data,
    ];
}

const rank = (bytes: number[]) =>
    bytes[0] === 0xff ? 0 : (bytes[0] & 0xf0) === 0x80 ? 1 : 2;

/** Events at ticks, written in order with the time between them. */
function track(events: { at: number; bytes: number[] }[]): number[] {
    const data: number[] = [];
    let last = 0;

    events
        .map((event, i) => ({ ...event, i }))
        // At one tick: names and tempo first, then note-offs, then the rest
        .sort(
            (a, b) => a.at - b.at || rank(a.bytes) - rank(b.bytes) || a.i - b.i,
        )
        .forEach((event) => {
            data.push(
                ...variable(Math.max(0, event.at - last)),
                ...event.bytes,
            );
            last = event.at;
        });

    return chunk('MTrk', [...data, 0, 0xff, 0x2f, 0]);
}

const tempoBytes = (bpm: number) => {
    const micro = Math.round(60000000 / bpm);

    return [
        0xff,
        0x51,
        3,
        (micro >> 16) & 255,
        (micro >> 8) & 255,
        micro & 255,
    ];
};

/** The song as a MIDI file. */
export function writeMidi(
    song: SongContent,
    title = 'Song',
): Uint8Array<ArrayBuffer> {
    const ticks = (beats: number) => Math.round(beats * PPQ);
    const name = (words: string) => {
        const bytes = text(words.slice(0, 120));

        return [0xff, 0x03, ...variable(bytes.length), ...bytes];
    };

    const steps = tempoSteps(song);
    const first = [
        { at: 0, bytes: name(title) },
        { at: 0, bytes: [0xff, 0x58, 4, song.beats, 2, 24, 8] },
        { at: 0, bytes: tempoBytes(song.tempo) },
        ...steps
            .filter((step) => step.beat > 0)
            .map((step) => ({
                at: ticks(step.beat),
                bytes: tempoBytes(step.bpm),
            })),
    ];

    const played = song.tracks.filter(
        (one) => one.kind === 'drums' || one.kind === 'notes',
    );
    // Drums on channel 10 (9 from 0); the rest in turn on the others
    const others = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
    let next = 0;
    const tracks = played.map((one) => {
        const ch = one.kind === 'drums' ? 9 : others[next++ % others.length];
        const events = [
            { at: 0, bytes: name(one.name) },
            ...(one.kind === 'drums'
                ? []
                : [
                      {
                          at: 0,
                          bytes: [0xc0 | ch, PROGRAMS[one.instrument] ?? 0],
                      },
                  ]),
        ];

        // The sustain pedal, controller 64
        for (const [from, to] of one.pedal ?? []) {
            events.push(
                { at: ticks(from), bytes: [0xb0 | ch, 64, 127] },
                { at: ticks(to), bytes: [0xb0 | ch, 64, 0] },
            );
        }

        for (const note of one.notes ?? []) {
            const velocity = Math.max(
                1,
                Math.min(127, Math.round(note.v * 127)),
            );
            events.push(
                { at: ticks(note.t), bytes: [0x90 | ch, note.p, velocity] },
                { at: ticks(note.t + note.d), bytes: [0x80 | ch, note.p, 0] },
            );
        }

        return track(events);
    });

    return new Uint8Array([
        ...chunk('MThd', [
            0,
            1,
            0,
            played.length + 1,
            (PPQ >> 8) & 255,
            PPQ & 255,
        ]),
        ...track(first),
        ...tracks.flat(),
    ]);
}

// ------------------------------------------------------------------ In

export type ReadMidi = {
    tempo: number;
    beats: number;
    bars: number;
    tracks: Pick<Track, 'name' | 'kind' | 'instrument' | 'notes' | 'pedal'>[];
};

/** A MIDI file's tracks as ours; an error says what is wrong with it. */
export function readMidi(bytes: Uint8Array): ReadMidi {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const word = (at: number) =>
        String.fromCharCode(...bytes.subarray(at, at + 4));

    if (bytes.length < 14 || word(0) !== 'MThd') {
        throw new Error('This is not a MIDI file.');
    }

    const division = view.getUint16(12);

    if (division & 0x8000) {
        throw new Error('MIDI files timed in SMPTE frames are not read.');
    }

    const pedalDown = new Map<string, number>();
    let at = 8 + view.getUint32(4);
    let tempo = 0;
    let beats = 0;
    // Notes by track and channel: each channel of a track its own track of ours
    const found = new Map<
        string,
        {
            name: string;
            program: number;
            drums: boolean;
            notes: Note[];
            pedal: [number, number][];
        }
    >();

    for (let n = 0; at + 8 <= bytes.length; n++) {
        const length = view.getUint32(at + 4);
        const end = Math.min(bytes.length, at + 8 + length);

        if (word(at) !== 'MTrk') {
            at = end;
            continue;
        }

        let i = at + 8;
        let tick = 0;
        let status = 0;
        let name = '';
        const programs = new Map<number, number>();
        const held = new Map<string, { tick: number; velocity: number }>();

        const readVariable = () => {
            let value = 0;
            let byte = 0;

            do {
                byte = bytes[i++];
                value = (value << 7) | (byte & 0x7f);
            } while (byte & 0x80 && i < end);

            return value;
        };

        const into = (channel: number) => {
            const key = `${n}:${channel}`;

            if (!found.has(key)) {
                found.set(key, {
                    name,
                    program: programs.get(channel) ?? 0,
                    drums: channel === 9,
                    notes: [],
                    pedal: [],
                });
            }

            return found.get(key)!;
        };

        while (i < end) {
            tick += readVariable();
            let type = bytes[i];

            if (type & 0x80) {
                i++;
            } else {
                // Running status: the last one again
                type = status;
            }

            if (type === 0xff) {
                const meta = bytes[i++];
                const size = readVariable();
                const data = bytes.subarray(i, i + size);
                i += size;

                if (meta === 0x51 && !tempo) {
                    tempo =
                        Math.round(
                            (60000000 /
                                ((data[0] << 16) | (data[1] << 8) | data[2])) *
                                100,
                        ) / 100;
                } else if (meta === 0x58 && !beats) {
                    beats = data[0];
                } else if (meta === 0x03 && !name) {
                    name = new TextDecoder().decode(data);
                }

                continue;
            }

            if (type === 0xf0 || type === 0xf7) {
                i += readVariable();
                continue;
            }

            status = type;
            const kind = type & 0xf0;
            const channel = type & 0x0f;
            const a = bytes[i++];
            const b = kind === 0xc0 || kind === 0xd0 ? 0 : bytes[i++];

            if (kind === 0xc0) {
                programs.set(channel, a);
                const known = found.get(`${n}:${channel}`);

                if (known && !known.notes.length) {
                    known.program = a;
                }
            } else if (kind === 0xb0 && a === 64) {
                // The sustain pedal: down from 64 up
                const beat = Math.round((tick / division) * 1000) / 1000;
                const down = pedalDown.get(`${n}:${channel}`);

                if (b >= 64 && down === undefined) {
                    pedalDown.set(`${n}:${channel}`, beat);
                } else if (b < 64 && down !== undefined) {
                    pedalDown.delete(`${n}:${channel}`);
                    into(channel).pedal.push([down, beat]);
                }
            } else if (kind === 0x90 && b > 0) {
                held.set(`${channel}:${a}`, { tick, velocity: b });
                into(channel);
            } else if (kind === 0x80 || (kind === 0x90 && b === 0)) {
                const began = held.get(`${channel}:${a}`);

                if (began) {
                    held.delete(`${channel}:${a}`);
                    into(channel).notes.push({
                        p: a,
                        t: Math.round((began.tick / division) * 1000) / 1000,
                        d: Math.max(
                            0.01,
                            Math.round(
                                ((tick - began.tick) / division) * 1000,
                            ) / 1000,
                        ),
                        v: Math.round((began.velocity / 127) * 100) / 100,
                    });
                }
            }
        }

        at = end;
    }

    beats = Math.max(2, Math.min(7, beats || 4));
    const tracks = [...found.values()]
        .filter((one) => one.notes.length)
        .map((one, i) => ({
            name: (one.name || (one.drums ? 'Drums' : `Track ${i + 1}`)).slice(
                0,
                60,
            ),
            kind: (one.drums ? 'drums' : 'notes') as Track['kind'],
            instrument: one.drums ? 'kit' : instrumentOf(one.program),
            notes: one.notes.sort((x, y) => x.t - y.t || x.p - y.p),
            ...(one.pedal.length ? { pedal: one.pedal } : {}),
        }));
    const last = Math.max(
        0,
        ...tracks.flatMap((one) => one.notes.map((note) => note.t + note.d)),
    );

    return {
        tempo: Math.max(30, Math.min(300, tempo || 120)),
        beats,
        bars: Math.max(1, Math.min(256, Math.ceil(last / beats))),
        tracks,
    };
}
