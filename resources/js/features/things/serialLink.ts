// A robot on USB (Web Serial, #148) as a Link: each message one line of
// JSON, newline-ended, both ways, at the link's baud rate (115200 unless
// said). Lines that aren't a message -- a sketch's own prints -- are passed
// by. The sketch on the board reads a line, does what its "set" says, and
// prints a line of its "joints" and "sensors" back.
import { ref } from 'vue';
import { askForPort, openProblem } from '@/lib/webSerial';
import type { SerialPortLike } from '@/lib/webSerial';
import { messageOf } from './link';
import type { FromRobot, Link, LinkState, ToRobot } from './link';

export type UsbOptions = {
    baudRate?: number;
    /** A port already chosen; else the browser asks for one. */
    port?: SerialPortLike;
};

/** The longest line kept waiting for its end: a board printing without newlines isn't let fill the page. */
const LONGEST = 4096;

/** Text as it comes, cut into whole lines; a line's \r is dropped. */
export class Lines {
    private rest = '';

    push(text: string): string[] {
        const parts = (this.rest + text).split('\n');
        this.rest = parts.pop() ?? '';

        if (this.rest.length > LONGEST) {
            this.rest = '';
        }

        return parts.map((line) => line.replace(/\r$/, ''));
    }
}

/**
 * A link to a board on USB: asks the browser for its port (unless given
 * one), opens it, and reads its lines. Resolves once open, or with its
 * state 'error' and `problem` said when it can't be; rejects only when no
 * port was chosen.
 */
export async function usbLink(options: UsbOptions = {}): Promise<Link> {
    const port = options.port ?? (await askForPort());

    if (!port) {
        throw new Error('No board was chosen.');
    }

    const link = portLink(port, options.baudRate ?? 115200);
    await link.opened;

    return link;
}

/** A link over this port: what usbLink makes, `opened` once it is open or has failed. */
export function portLink(
    port: SerialPortLike,
    baudRate: number,
): Link & { opened: Promise<void> } {
    const state = ref<LinkState>('connecting');
    const problem = ref('');
    const hearing = new Set<(message: FromRobot) => void>();
    const encoder = new TextEncoder();
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
    let closing = false;

    const ended = (why: string) => {
        if (state.value === 'closed' || state.value === 'error') {
            return;
        }

        state.value = why ? 'error' : 'closed';
        problem.value = why;
    };

    const unplugged = () => {
        ended('The board was unplugged.');
        void letGo();
    };

    const letGo = async () => {
        port.removeEventListener?.('disconnect', unplugged);
        await reader?.cancel().catch(() => {});
        reader?.releaseLock();
        writer?.releaseLock();
        reader = null;
        writer = null;
        await port.close().catch(() => {});
    };

    const listen = async () => {
        const decoder = new TextDecoder();
        const lines = new Lines();

        try {
            for (;;) {
                const { value, done } = await reader!.read();

                if (done) {
                    break;
                }

                for (const line of lines.push(
                    decoder.decode(value, { stream: true }),
                )) {
                    const message = messageOf(line);

                    if (message) {
                        hearing.forEach((hear) => hear(message));
                    }
                }
            }
        } catch {
            if (!closing) {
                ended('The board stopped answering: is it still plugged in?');
            }
        }

        if (!closing) {
            ended('');
            void letGo();
        }
    };

    const opened = (async () => {
        try {
            await port.open({ baudRate });
        } catch (error) {
            ended(openProblem(error));

            return;
        }

        reader = port.readable!.getReader();
        writer = port.writable!.getWriter();
        port.addEventListener?.('disconnect', unplugged);
        state.value = 'open';
        void listen();
    })();

    return {
        kind: 'usb',
        state,
        problem,
        opened,
        send(message: ToRobot) {
            if (state.value !== 'open' || !writer) {
                return;
            }

            writer
                .write(encoder.encode(`${JSON.stringify(message)}\n`))
                .catch(() => ended('The board can’t be written to.'));
        },
        listen(hear) {
            hearing.add(hear);

            return () => hearing.delete(hear);
        },
        close() {
            if (closing) {
                return;
            }

            closing = true;
            hearing.clear();
            ended('');
            void letGo();
        },
    };
}
