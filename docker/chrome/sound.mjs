// What a filmed check's page plays, kept to go in its film. The container
// runs a PulseAudio server with no speakers (PULSE_SERVER, started by the
// compose command); each filmed check gets a sound card of its own on it --
// a pipe sink -- and a browser of its own playing into that alone, so two
// checks filmed at once never hear each other. What reaches the card is
// recorded as it plays (raw 48 kHz stereo, through a pipe), from a moment
// noted on the clock the film's steps are counted by, so the two can be
// laid side by side once the film is made (asMp4).
//
// Without PulseAudio -- an older image -- films are made silent, as before.

import { execFile, spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export const RATE = 48000;
export const CHANNELS = 2;

let ready = null;

/** Whether there is a sound server to play into, asked once. */
export function canHear() {
    ready ??= run('pactl', ['info'], { timeout: 5000 }).then(
        () => true,
        () => false,
    );

    return ready;
}

/**
 * A sound card of its own, recorded into `dir` from now: `env` is what a
 * browser plays into it with; `stop()` ends the recording and takes the card
 * away, answering with the raw file and when it began (Date.now()) -- or
 * null when nothing came.
 *
 * The card is a pipe sink timed by the clock: it writes what is played, and
 * silence between, as it happens, into a pipe read here. Taking the card
 * away closes the pipe, so the recording ends whole -- where a recorder of a
 * card's monitor (parec) loses what it still held when stopped.
 */
export async function listen(dir, name) {
    if (!(await canHear())) {
        return null;
    }

    const sink = `film_${name.replace(/[^a-z0-9]/gi, '').slice(0, 24)}`;
    const pipe = join(dir, `${sink}.fifo`);
    let module;

    try {
        ({ stdout: module } = await run(
            'pactl',
            [
                'load-module',
                'module-pipe-sink',
                `sink_name=${sink}`,
                `file=${pipe}`,
                'format=s16le',
                `rate=${RATE}`,
                `channels=${CHANNELS}`,
                'use_system_clock_for_timing=yes',
            ],
            { timeout: 5000 },
        ));
    } catch {
        return null;
    }

    const file = join(dir, `${sink}.pcm`);
    const out = createWriteStream(file);
    const reader = spawn('cat', [pipe], {
        stdio: ['ignore', 'pipe', 'ignore'],
    });
    // When the first of it came: what lines it up with the film
    let from = null;
    reader.stdout.once('data', () => (from = Date.now()));
    reader.stdout.pipe(out);
    const written = new Promise((resolve) => out.on('close', resolve));
    let stopped = null;

    function stop() {
        stopped ??= (async () => {
            await run('pactl', ['unload-module', module.trim()], {
                timeout: 5000,
            }).catch(() => {});
            // The pipe closed, what was in it comes out; a reader stuck
            // anyway is not waited on for ever
            const late = setTimeout(() => reader.kill('SIGKILL'), 3000);
            await written;
            clearTimeout(late);

            if (from === null) {
                await rm(file, { force: true });

                return null;
            }

            return { file, from };
        })();

        return stopped;
    }

    return {
        sink,
        env: { ...process.env, PULSE_SINK: sink },
        stop,
    };
}
