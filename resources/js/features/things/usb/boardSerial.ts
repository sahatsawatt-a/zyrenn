// A thing's board on USB as its serial monitor sees it (#170): its port
// opened at 115200, each line it prints heard, a line sent to it; and its
// Wi-Fi given to it over that line -- `join <name> | <password>`, which the
// sketch Zyrenn makes keeps on the board. The password goes to the board
// only: never shown, kept or sent to the app.
import { openProblem } from '@/lib/webSerial';
import type { SerialPortLike } from '@/lib/webSerial';
import { Lines } from '../serialLink';

export type BoardSerial = {
    send(line: string): Promise<void>;
    close(): Promise<void>;
    /** Resolves when it has stopped: closed, or unplugged (with why). */
    ended: Promise<string>;
};

/**
 * The port opened, each line it prints given to `heard`; or why it couldn't
 * be opened, in words.
 */
export async function openBoard(
    port: SerialPortLike,
    heard: (line: string) => void,
    baudRate = 115200,
): Promise<BoardSerial | string> {
    try {
        await port.open({ baudRate });
    } catch (error) {
        return openProblem(error);
    }

    const reader = port.readable!.getReader();
    const writer = port.writable!.getWriter();
    const encoder = new TextEncoder();
    let closing = false;
    let end: (why: string) => void = () => {};
    const ended = new Promise<string>((resolve) => (end = resolve));

    const letGo = async () => {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
        writer.releaseLock();
        await port.close().catch(() => {});
    };

    void (async () => {
        const decoder = new TextDecoder();
        const lines = new Lines();
        let why = '';

        try {
            for (;;) {
                const { value, done } = await reader.read();

                if (done) {
                    break;
                }

                lines
                    .push(decoder.decode(value, { stream: true }))
                    .forEach(heard);
            }
        } catch {
            why = closing
                ? ''
                : 'The board stopped answering: is it still plugged in?';
        }

        if (!closing) {
            await letGo();
        }

        end(why);
    })();

    return {
        async send(line: string) {
            await writer.write(encoder.encode(`${line}\n`));
        },
        async close() {
            if (closing) {
                return;
            }

            closing = true;
            await letGo();
        },
        ended,
    };
}

/** What a Wi-Fi name and password can't be, said; '' when they will do. */
export function wifiProblem(name: string, password: string): string {
    if (!name.trim()) {
        return 'Its name, as your phone lists it.';
    }

    if (name.length > 32 || /[|\r\n]/.test(name)) {
        return 'A Wi-Fi name is 32 letters at most, without | or a new line.';
    }

    if (password.length > 63 || /[\r\n]/.test(password)) {
        return 'A Wi-Fi password is 63 letters at most, on one line.';
    }

    if (password && password.length < 8) {
        return 'A Wi-Fi password is 8 letters at least (or none, for an open network).';
    }

    return '';
}

/** The line that gives the board its Wi-Fi. */
export const joinLine = (name: string, password: string): string =>
    `join ${name.trim()} | ${password}`;

/** A line sent, as the monitor shows it: a password never. */
export const shownSent = (line: string): string =>
    line.replace(/^(join .*?\|)\s*.*$/, '$1 ••••••••');
