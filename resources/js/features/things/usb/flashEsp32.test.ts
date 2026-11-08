// The flasher against a pretend ESP32 (tests/e2e/fake-esp32.js): the
// bootloader spoken to as esptool-js speaks to a real one, each file
// written whole at its offset, and the board reset to run it.
import { inflateSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SerialPortLike } from '@/lib/webSerial';
import { flashEsp32 } from './flashEsp32';
import type { FirmwareFile } from './flashEsp32';

type Board = {
    flashed: { offset: number; size: number; blocks: Uint8Array[] }[];
    resets: number;
    events: string[];
    heard: string[];
};
type Fake = {
    makePort(options?: { name?: string }): SerialPortLike & { board: Board };
};

let fake: Fake;

beforeAll(async () => {
    // @ts-expect-error plain JavaScript, shared with the browser suites
    await import('../../../../../tests/e2e/fake-esp32.js');
    fake = (globalThis as unknown as { fakeEsp32: Fake }).fakeEsp32;
});

const file = (
    offset: number,
    name: string,
    size: number,
    seed: number,
): [FirmwareFile, Uint8Array] => {
    const bytes = Uint8Array.from(
        { length: size },
        (_, i) => (i * seed + (i >> 7)) & 0xff,
    );

    return [
        { offset, name, data: Buffer.from(bytes).toString('base64') },
        bytes,
    ];
};

describe('flashEsp32', () => {
    it('writes each file whole at its offset, then resets the board to run it', async () => {
        const port = fake.makePort({ name: 'Plant bench' });
        const files = [
            file(0x1000, 'sketch.ino.bootloader.bin', 24_000, 7),
            file(0x8000, 'sketch.ino.partitions.bin', 3072, 3),
            file(0xe000, 'boot_app0.bin', 8192, 0),
            file(0x10000, 'sketch.ino.bin', 90_000, 13),
        ];
        const progress: number[] = [];
        const said: string[] = [];

        await flashEsp32(
            port,
            files.map(([given]) => given),
            {
                onProgress: (done, total) => progress.push(done / total),
                onSay: (line) => said.push(line),
            },
        );

        expect(
            port.board.flashed.map((each) => [each.offset, each.size]),
        ).toEqual(files.map(([given, bytes]) => [given.offset, bytes.length]));

        for (const [i, [, bytes]] of files.entries()) {
            const written = inflateSync(
                Buffer.concat(port.board.flashed[i].blocks),
            );
            expect(new Uint8Array(written)).toEqual(bytes);
        }

        expect(progress.at(-1)).toBe(1);
        expect(progress).toEqual([...progress].sort((a, b) => a - b));
        expect(said.join('\n')).toContain('ESP32');
        // Reset after the last file, to run it
        expect(port.board.events.at(-1)).toBe('reset');
        expect(
            port.board.events.filter((each) => each === 'flash'),
        ).toHaveLength(4);
    }, 30_000);

    it('lets the port go even when the board never answers', async () => {
        const port = fake.makePort();
        // A board that hears nothing: whatever is written goes nowhere
        const deaf: SerialPortLike = {
            ...port,
            async open(options) {
                await port.open(options);
                deaf.readable = port.readable;
                deaf.writable = new WritableStream();
            },
            async close() {
                await port.close();
            },
        };

        await expect(
            flashEsp32(deaf, [file(0x10000, 'sketch.ino.bin', 100, 1)[0]]),
        ).rejects.toThrow();
        // Closed again, so it can be opened again
        await expect(port.open({ baudRate: 115200 })).resolves.toBeUndefined();
    }, 60_000);
});
