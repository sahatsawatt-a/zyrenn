// A compiled sketch written to a real Arduino Uno on USB, from the browser
// (Web Serial), the way the Arduino IDE does it (avrdude's "arduino"
// programmer): the board reset by its DTR and RTS lines, so its bootloader
// (Optiboot) listens for a moment, then spoken to in STK500 version 1 at
// 115200 baud -- in sync, set up, each 128-byte page loaded at its word
// address and written, read back to check, and let go to run it.
//
// It speaks to a FlashPort, not to Web Serial itself, so a test can stand a
// fake board behind it; usbPort makes one of a Web Serial port.
import { openProblem } from '@/lib/webSerial';
import type { SerialPortLike, SerialSignals } from '@/lib/webSerial';
import { programOf } from './hex';

export type FlashPort = {
    write(bytes: Uint8Array): Promise<void>;
    /** The next bytes the board sends; null once there will be no more. */
    read(): Promise<Uint8Array | null>;
    signals(signals: SerialSignals): Promise<void>;
};

export type FlashStage = 'connecting' | 'writing' | 'checking' | 'done';

export type FlashOptions = {
    /** Each step along: so many bytes of the whole, written or checked. */
    onProgress?: (stage: FlashStage, done: number, total: number) => void;
    /** Read each page back after writing it all. On unless false. */
    verify?: boolean;
    /** How it waits: a test's own, so nothing sleeps. */
    wait?: (ms: number) => Promise<void>;
};

// STK500v1, as Optiboot answers it
export const STK = {
    OK: 0x10,
    INSYNC: 0x14,
    EOP: 0x20,
    GET_SYNC: 0x30,
    SET_DEVICE: 0x42,
    SET_DEVICE_EXT: 0x45,
    ENTER_PROGMODE: 0x50,
    LEAVE_PROGMODE: 0x51,
    LOAD_ADDRESS: 0x55,
    PROG_PAGE: 0x64,
    READ_PAGE: 0x74,
    READ_SIGN: 0x75,
} as const;

export const PAGE = 128;
// An ATmega328P's own words for itself
export const SIGNATURE = [0x1e, 0x95, 0x0f];
// What Optiboot leaves of the 32 KB: its own 512 bytes at the top
export const ROOM = 0x8000 - 512;
// The 328P described as avrdude describes it (STK500 SET_DEVICE): device
// code 0x86, 128-byte pages, 1 KB of EEPROM, 32 KB of flash
const DEVICE = [
    0x86, 0x00, 0x00, 0x01, 0x01, 0x01, 0x01, 0x03, 0xff, 0xff, 0xff, 0xff,
    0x00, 0x80, 0x04, 0x00, 0x00, 0x00, 0x80, 0x00,
];
const DEVICE_EXT = [0x05, 0x04, 0xd7, 0xc2, 0x00];

// How long a reply may take, and how often it tries for the first one --
// Optiboot listens about a second after a reset
const ANSWER_MS = 500;
const SYNC_TRIES = 10;
const SYNC_MS = 200;

const NO_ANSWER =
    'No answer from the board: is it an Uno on this port? Check its USB lead, close the Arduino IDE’s Serial Monitor (or anything else using it) and try again.';
const STOPPED =
    'The board stopped answering part way: unplug it, plug it in again and try once more.';

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** What the board sends, kept until asked for, so nothing between asks is lost. */
class Incoming {
    private bytes: number[] = [];
    private wake: (() => void) | null = null;
    private ended = false;

    constructor(read: () => Promise<Uint8Array | null>) {
        void this.pump(read);
    }

    private async pump(read: () => Promise<Uint8Array | null>) {
        try {
            for (;;) {
                const got = await read();

                if (!got) {
                    break;
                }

                for (const byte of got) {
                    this.bytes.push(byte);
                }

                this.wake?.();
            }
        } catch {
            // Gone: said as no answer
        } finally {
            this.ended = true;
            this.wake?.();
        }
    }

    drop(): void {
        this.bytes.length = 0;
    }

    /** So many bytes, or null when they don't come in time. */
    async take(
        count: number,
        ms: number,
        wait: (ms: number) => Promise<void>,
    ): Promise<number[] | null> {
        let late = false;

        void wait(ms).then(() => {
            late = true;
            this.wake?.();
        });

        while (this.bytes.length < count) {
            if (late || this.ended) {
                return null;
            }

            await new Promise<void>((done) => (this.wake = done));
            this.wake = null;
        }

        return this.bytes.splice(0, count);
    }
}

/**
 * Writes the program in `hex` (Intel HEX, as compileSketch gives it) to the
 * Uno behind `port`, already open at 115200 baud. Throws with what went
 * wrong, in words for a person.
 */
export async function flashUno(
    port: FlashPort,
    hex: string,
    { onProgress, verify = true, wait = sleep }: FlashOptions = {},
): Promise<void> {
    const program = programOf(hex);

    if (program.length > ROOM) {
        throw new Error(
            `The sketch is ${program.length} bytes: an Uno has room for ${ROOM} beside its bootloader.`,
        );
    }

    const pages = Math.ceil(program.length / PAGE);
    const total = pages * PAGE;
    const incoming = new Incoming(() => port.read());

    /** A command sent, and its reply's bytes between INSYNC and OK. */
    const ask = async (
        command: number[],
        replyBytes = 0,
        ms = ANSWER_MS,
        lost = STOPPED,
    ): Promise<number[]> => {
        await port.write(Uint8Array.from([...command, STK.EOP]));
        const reply = await incoming.take(replyBytes + 2, ms, wait);

        if (!reply) {
            throw new Error(lost);
        }

        if (reply[0] !== STK.INSYNC || reply.at(-1) !== STK.OK) {
            throw new Error(
                lost === STOPPED
                    ? 'The board answered out of step: unplug it, plug it in again and try once more.'
                    : NO_ANSWER,
            );
        }

        return reply.slice(1, -1);
    };

    onProgress?.('connecting', 0, total);

    // Reset: DTR and RTS let go, then held, as the IDE does -- the Uno's
    // DTR capacitor turns the change into a pulse on its RESET
    await port.signals({ dataTerminalReady: false, requestToSend: false });
    await wait(250);
    await port.signals({ dataTerminalReady: true, requestToSend: true });
    await wait(50);
    incoming.drop();

    let synced = false;

    for (let tries = 0; tries < SYNC_TRIES && !synced; tries++) {
        try {
            await ask([STK.GET_SYNC], 0, SYNC_MS, NO_ANSWER);
            synced = true;
        } catch {
            // Bytes left of a running sketch, or the bootloader not yet up
            incoming.drop();
        }
    }

    if (!synced) {
        throw new Error(NO_ANSWER);
    }

    // A late answer to a try before is let go, and it is asked once more:
    // each reply after is the one to what was just asked
    await wait(30);
    incoming.drop();
    await ask([STK.GET_SYNC], 0, ANSWER_MS, NO_ANSWER);

    const signature = await ask([STK.READ_SIGN], 3);

    if (signature.some((byte, at) => byte !== SIGNATURE[at])) {
        throw new Error(
            `That board isn’t an Uno: its chip calls itself ${signature
                .map((byte) => byte.toString(16).padStart(2, '0'))
                .join(' ')}, where an Uno's ATmega328P says 1e 95 0f.`,
        );
    }

    await ask([STK.SET_DEVICE, ...DEVICE]);
    await ask([STK.SET_DEVICE_EXT, ...DEVICE_EXT]);
    await ask([STK.ENTER_PROGMODE]);

    const pageAt = (n: number) => {
        const page = new Uint8Array(PAGE).fill(0xff);
        page.set(program.subarray(n * PAGE, (n + 1) * PAGE));

        return page;
    };
    // Flash is addressed in 16-bit words: low byte first
    const load = (n: number) => {
        const word = (n * PAGE) / 2;

        return ask([STK.LOAD_ADDRESS, word & 0xff, word >> 8]);
    };

    for (let n = 0; n < pages; n++) {
        await load(n);
        // 'F' for flash
        await ask([STK.PROG_PAGE, 0x00, PAGE, 0x46, ...pageAt(n)]);
        onProgress?.('writing', (n + 1) * PAGE, total);
    }

    if (verify) {
        for (let n = 0; n < pages; n++) {
            await load(n);
            const read = await ask([STK.READ_PAGE, 0x00, PAGE, 0x46], PAGE);
            const written = pageAt(n);
            const differs = read.findIndex((byte, at) => byte !== written[at]);

            if (differs >= 0) {
                throw new Error(
                    `What was written didn’t read back the same (byte ${n * PAGE + differs}): try again, or with another USB lead.`,
                );
            }

            onProgress?.('checking', (n + 1) * PAGE, total);
        }
    }

    // Let go: Optiboot starts the sketch
    await ask([STK.LEAVE_PROGMODE]);
    onProgress?.('done', total, total);
}

/**
 * A Web Serial port as a FlashPort, open at 115200 baud; `close` lets it
 * go again, for the serial link or the IDE to have.
 */
export async function usbPort(
    port: SerialPortLike,
): Promise<FlashPort & { close(): Promise<void> }> {
    await port.open({ baudRate: 115200 });

    const reader = port.readable!.getReader();
    const writer = port.writable!.getWriter();

    return {
        write: (bytes) => writer.write(bytes),
        read: async () => {
            const { value, done } = await reader.read();

            return done ? null : (value ?? new Uint8Array());
        },
        signals: (signals) => port.setSignals(signals),
        async close() {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
            writer.releaseLock();
            await port.close().catch(() => {});
        },
    };
}

/**
 * The program written to the Uno on this Web Serial port (askForPort's),
 * the port opened for it and let go after, however it went.
 */
export async function flashOverUsb(
    port: SerialPortLike,
    hex: string,
    options: FlashOptions = {},
): Promise<void> {
    let open: Awaited<ReturnType<typeof usbPort>>;

    try {
        open = await usbPort(port);
    } catch (error) {
        throw new Error(openProblem(error));
    }

    try {
        await flashUno(open, hex, options);
    } finally {
        await open.close();
    }
}
