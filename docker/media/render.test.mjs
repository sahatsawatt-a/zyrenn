import { mkdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { command, totalOf } from './render.mjs';

// What render.mjs made before anything an expert may set existed, kept word for
// word in render.golden.json: an edit with none of it must go on making exactly
// these arguments, because the service is shared and running.
const golden = JSON.parse(
    readFileSync(new URL('./render.golden.json', import.meta.url), 'utf8'),
);
mkdirSync(golden.work, { recursive: true });

const make = (edit, music = null) =>
    command(
        edit,
        golden.files,
        golden.probes,
        music,
        golden.work,
        '/tmp/out.mp4',
    );
const graphOf = ({ args }) => args[args.indexOf('-filter_complex') + 1];
const piece = (source, from, to, more = {}) => ({
    source,
    from,
    to,
    speed: 1,
    mute: false,
    ...more,
});

describe('an edit with no expert settings', () => {
    it.each(golden.cases)('makes the same arguments: $name', async (one) => {
        expect(await make(one.edit, one.music)).toEqual(one.made);
    });
});

describe('an edit with expert settings', () => {
    it('encodes as its export says', async () => {
        const { args } = await make({
            pieces: [piece('clip', 0, 5)],
            export: {
                codec: 'hevc',
                crf: 28,
                preset: 'slow',
                fps: 25,
                audio_bitrate: 256,
                bt709: true,
            },
        });
        const line = args.join(' ');

        expect(line).toContain('-c:v libx265 -tag:v hvc1');
        expect(line).toContain('-preset slow -crf 28');
        expect(line).toContain(
            '-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv',
        );
        expect(line).toContain('-b:a 256k');
        expect(line).toContain('+faststart');
        expect(graphOf({ args })).toContain('fps=25,');
    });

    it('takes a bitrate in place of a CRF', async () => {
        const { args } = await make({
            pieces: [piece('clip', 0, 5)],
            export: { bitrate: 1500 },
        });

        expect(args.join(' ')).toContain('-b:v 1500k');
        expect(args).not.toContain('-crf');
    });

    it('gives a piece with no grade no colour filter', async () => {
        const graph = graphOf(
            await make({
                pieces: [
                    piece('clip', 0, 5, { grade: { saturation: 1.5 } }),
                    piece('clip', 5, 9),
                ],
            }),
        );
        const [graded, , plain] = graph.split(';');

        expect(graded).toContain('lutrgb=');
        expect(graded).toContain('eq=saturation=1.5');
        expect(plain).not.toMatch(/lutrgb|eq=|scale=in_color/);
    });

    it('counts what transitions overlap, and joins by them', async () => {
        const pieces = [
            piece('clip', 0, 4, {
                transition: { kind: 'wipeleft', duration: 1 },
            }),
            piece('clip', 4, 6),
            piece('other', 0, 3),
        ];
        const made = await make({ pieces });
        const graph = graphOf(made);

        expect(totalOf(pieces)).toBe(8);
        expect(made.total).toBe(8);
        expect(graph).toContain(
            'xfade=transition=wipeleft:duration=1.000:offset=3.000',
        );
        expect(graph).toContain('acrossfade=d=1.000');
        expect(graph).not.toContain('concat=n=3');
    });

    it('takes no notice of a transition on the last piece', async () => {
        const graph = graphOf(
            await make({
                pieces: [
                    piece('clip', 0, 4),
                    piece('clip', 4, 6, {
                        transition: { kind: 'fade', duration: 1 },
                    }),
                ],
            }),
        );

        expect(graph).not.toContain('xfade');
        expect(graph).toContain('concat=n=2:v=1:a=1');
    });

    it('measures a loudness target on the sound alone, then uses what it found', async () => {
        const edit = {
            pieces: [piece('clip', 0, 5)],
            sound: { own: 1, music: null, music_volume: 0.5, loudness: -16 },
        };
        const measuring = await command(
            edit,
            golden.files,
            golden.probes,
            null,
            golden.work,
            '/tmp/out.mp4',
            { measuring: true },
        );

        expect(measuring.args).toContain('info');
        expect(graphOf(measuring)).toContain('print_format=json');
        expect(graphOf(measuring)).not.toContain('[0:v]');
        expect(measuring.args.slice(-3)).toEqual(['-f', 'null', '-']);

        const second = await command(
            edit,
            golden.files,
            golden.probes,
            null,
            golden.work,
            '/tmp/out.mp4',
            {
                measured: {
                    input_i: '-30.5',
                    input_lra: '14.2',
                    input_tp: '-9.1',
                    input_thresh: '-41',
                    target_offset: '0.3',
                },
            },
        );

        expect(graphOf(second)).toContain(
            'LRA=15:measured_I=-30.5:measured_LRA=14.2:measured_TP=-9.1:measured_thresh=-41:offset=0.3:linear=true',
        );
        expect(second.args.join(' ')).toContain('-ar 48000');
    });

    it('leaves silence alone rather than bring it anywhere', async () => {
        const made = await command(
            {
                pieces: [piece('clip', 0, 5, { mute: true })],
                sound: { own: 1, loudness: -16 },
            },
            golden.files,
            golden.probes,
            null,
            golden.work,
            '/tmp/out.mp4',
            { measured: { input_i: '-inf' } },
        );

        expect(graphOf(made)).not.toContain('loudnorm');
    });

    it('ducks music under its own sound, cleaned first', async () => {
        const graph = graphOf(
            await make(
                {
                    pieces: [piece('clip', 0, 5, { gain: -6 })],
                    sound: {
                        own: 1,
                        music: 'x',
                        music_volume: 0.5,
                        duck: 12,
                        low_cut: 80,
                        noise: 12,
                    },
                },
                '/drive/a/song.mp3',
            ),
        );

        expect(graph).toContain('volume=-6dB');
        expect(graph).toContain(
            '[sound]highpass=f=80,afftdn=nr=12:tn=1,volume=1',
        );
        expect(graph).toContain('[music][key]sidechaincompress=threshold=0.01');
    });
});
