import { describe, expect, it, vi } from 'vitest';
import type { SerialPortLike } from '@/lib/webSerial';
import type { FromRobot } from './link';
import { Lines, portLink } from './serialLink';

// A robot on USB as a link, against a fake port: what the board sends is
// pushed into its readable side a piece at a time, what is sent is read off
// its writable side. No serial port.

const fakePort = (fails?: Error) => {
    let push: ReadableStreamDefaultController<Uint8Array> | null = null;
    const written: string[] = [];
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    const port: SerialPortLike & { closed: boolean } = {
        closed: false,
        readable: new ReadableStream<Uint8Array>({
            start: (controller) => {
                push = controller;
            },
        }),
        writable: new WritableStream<Uint8Array>({
            write: (chunk) => {
                written.push(decoder.decode(chunk));
            },
        }),
        open: async () => {
            if (fails) {
                throw fails;
            }
        },
        close: async () => {
            port.closed = true;
        },
        setSignals: async () => {},
    };

    return {
        port,
        written,
        say: (text: string) => push!.enqueue(encoder.encode(text)),
    };
};

describe('a robot on USB, as a link', () => {
    it('cuts what comes into lines, however it is split', () => {
        const lines = new Lines();

        expect(lines.push('{"a":1}\r\n{"b"')).toEqual(['{"a":1}']);
        expect(lines.push(':2}\nhel')).toEqual(['{"b":2}']);
        expect(lines.push('lo\n')).toEqual(['hello']);
    });

    it('hears each line of JSON, passes the rest by, and sends a line of its own', async () => {
        const { port, written, say } = fakePort();
        const link = portLink(port, 115200);
        const heard: FromRobot[] = [];

        expect(link.kind).toBe('usb');
        await link.opened;
        expect(link.state.value).toBe('open');
        link.listen((message) => heard.push(message));

        say('{"joints":{"arm":4');
        say('5}}\r\nready, distance 12\n{"sensors":{"front":12}}\n');
        await vi.waitFor(() => expect(heard).toHaveLength(2));
        expect(heard).toEqual([
            { joints: { arm: 45 } },
            { sensors: { front: 12 } },
        ]);

        link.send({ set: { arm: 90, left: -0.5 } });
        await vi.waitFor(() =>
            expect(written).toEqual(['{"set":{"arm":90,"left":-0.5}}\n']),
        );

        link.close();
        expect(link.state.value).toBe('closed');
        await vi.waitFor(() => expect(port.closed).toBe(true));
    });

    it("says why when the port can't be opened", async () => {
        const { port } = fakePort(
            Object.assign(new Error('busy'), { name: 'NetworkError' }),
        );
        const link = portLink(port, 115200);

        await link.opened;
        expect(link.state.value).toBe('error');
        expect(link.problem.value).toMatch(/close the Arduino IDE/);
    });
});
