import { describe, expect, it } from 'vitest';
import blink from './fixtures/blink.hex?raw';
import { PAGE, STK, flashUno } from './flash';
import type { FlashPort, FlashStage } from './flash';
import { programOf } from './hex';

// The flasher against a fake Uno: Optiboot's side of STK500v1, kept as a
// real one keeps it -- its flash, the address loaded, each command's length
// and the answer to it. No serial port, nothing sleeps.

type Quirks = {
    // Its chip's signature
    signature?: number[];
    // Answers nothing at all: no board, or not a bootloader
    deaf?: boolean;
    // Not up yet for so many GET_SYNCs after the reset
    slow?: number;
    // Reads a byte back wrong
    corrupt?: number;
};

class FakeUno implements FlashPort {
    flash = new Uint8Array(0x8000).fill(0xff);
    // Each command as it came: its first byte, and a LOAD_ADDRESS's word
    commands: string[] = [];
    resets = 0;
    private dtr = true;
    private address = 0;
    private inbox: number[] = [];
    private out: number[] = [];
    private reader: ((bytes: Uint8Array | null) => void) | null = null;
    private syncs = 0;

    constructor(private quirks: Quirks = {}) {}

    async signals(signals: { dataTerminalReady?: boolean }) {
        // DTR held again after being let go: its capacitor resets the chip
        if (signals.dataTerminalReady && !this.dtr) {
            this.resets++;
        }

        this.dtr = !!signals.dataTerminalReady;
    }

    async write(bytes: Uint8Array) {
        this.inbox.push(...bytes);
        this.handle();
    }

    read(): Promise<Uint8Array | null> {
        if (this.out.length) {
            return Promise.resolve(Uint8Array.from(this.out.splice(0)));
        }

        return new Promise((done) => (this.reader = done));
    }

    private send(...bytes: number[]) {
        this.out.push(...bytes);

        if (this.reader) {
            const reader = this.reader;
            this.reader = null;
            reader(Uint8Array.from(this.out.splice(0)));
        }
    }

    // How long each command is, with its EOP
    private lengthOf(): number | null {
        const [command] = this.inbox;

        switch (command) {
            case STK.GET_SYNC:
            case STK.ENTER_PROGMODE:
            case STK.LEAVE_PROGMODE:
            case STK.READ_SIGN:
                return 2;
            case STK.SET_DEVICE:
                return 22;
            case STK.SET_DEVICE_EXT:
                return 7;
            case STK.LOAD_ADDRESS:
                return 4;
            case STK.READ_PAGE:
                return 5;
            case STK.PROG_PAGE:
                return this.inbox.length >= 3
                    ? 5 + ((this.inbox[1] << 8) | this.inbox[2])
                    : null;
            default:
                return 1;
        }
    }

    private handle() {
        for (;;) {
            const length = this.lengthOf();

            if (length === null || this.inbox.length < length) {
                return;
            }

            const command = this.inbox.splice(0, length);
            const [code] = command;

            if (this.quirks.deaf || command.at(-1) !== STK.EOP) {
                continue;
            }

            if (
                code === STK.GET_SYNC &&
                this.syncs++ < (this.quirks.slow ?? 0)
            ) {
                continue;
            }

            this.commands.push(
                code === STK.LOAD_ADDRESS
                    ? `load ${command[1] | (command[2] << 8)}`
                    : `0x${code.toString(16)}`,
            );

            switch (code) {
                case STK.READ_SIGN:
                    this.send(
                        STK.INSYNC,
                        ...(this.quirks.signature ?? [0x1e, 0x95, 0x0f]),
                        STK.OK,
                    );
                    break;
                case STK.LOAD_ADDRESS:
                    this.address = (command[1] | (command[2] << 8)) * 2;
                    this.send(STK.INSYNC, STK.OK);
                    break;
                case STK.PROG_PAGE:
                    this.flash.set(command.slice(4, -1), this.address);
                    this.send(STK.INSYNC, STK.OK);
                    break;
                case STK.READ_PAGE: {
                    const size = (command[1] << 8) | command[2];
                    const page = [
                        ...this.flash.subarray(
                            this.address,
                            this.address + size,
                        ),
                    ];

                    if (
                        this.quirks.corrupt !== undefined &&
                        this.quirks.corrupt >= this.address &&
                        this.quirks.corrupt < this.address + size
                    ) {
                        page[this.quirks.corrupt - this.address] ^= 0xff;
                    }

                    this.send(STK.INSYNC, ...page, STK.OK);
                    break;
                }
                default:
                    this.send(STK.INSYNC, STK.OK);
            }
        }
    }
}

// Waits that take no time: a turn of the event loop, so whatever is on its
// way arrives first
const wait = () => new Promise<void>((done) => setTimeout(done, 0));

describe('a sketch written to a real Uno (STK500v1, Optiboot)', () => {
    it('resets it, writes each page at its word address, checks it and lets it run', async () => {
        const board = new FakeUno();
        const program = programOf(blink);
        const seen: [FlashStage, number, number][] = [];

        await flashUno(board, blink, {
            wait,
            onProgress: (stage, done, total) => seen.push([stage, done, total]),
        });

        const pages = Math.ceil(program.length / PAGE);
        expect(board.resets).toBe(1);
        expect([...board.flash.subarray(0, program.length)]).toEqual([
            ...program,
        ]);
        // Past the program, nothing written
        expect(board.flash[pages * PAGE]).toBe(0xff);

        const loads = Array.from({ length: pages }, (_, n) => `load ${n * 64}`);
        expect(board.commands).toEqual([
            '0x30',
            '0x30',
            '0x75',
            '0x42',
            '0x45',
            '0x50',
            ...loads.flatMap((load) => [load, '0x64']),
            ...loads.flatMap((load) => [load, '0x74']),
            '0x51',
        ]);
        expect(seen[0]).toEqual(['connecting', 0, pages * PAGE]);
        expect(seen.at(-1)).toEqual(['done', pages * PAGE, pages * PAGE]);
        expect(seen.filter(([stage]) => stage === 'writing')).toHaveLength(
            pages,
        );
    });

    it('waits for a bootloader slow to listen after the reset', async () => {
        const board = new FakeUno({ slow: 3 });

        await flashUno(board, blink, { wait, verify: false });
        expect(board.commands.at(-1)).toBe('0x51');
    });

    it('says so when nothing answers', async () => {
        await expect(
            flashUno(new FakeUno({ deaf: true }), blink, { wait }),
        ).rejects.toThrow(
            'No answer from the board: is it an Uno on this port?',
        );
    });

    it("won't write to a chip that isn't an Uno's", async () => {
        const board = new FakeUno({ signature: [0x1e, 0x98, 0x01] });

        await expect(flashUno(board, blink, { wait })).rejects.toThrow(
            /isn’t an Uno: its chip calls itself 1e 98 01/,
        );
        expect(board.commands).not.toContain('0x64');
    });

    it('says when what was written reads back different', async () => {
        await expect(
            flashUno(new FakeUno({ corrupt: 200 }), blink, { wait }),
        ).rejects.toThrow('didn’t read back the same (byte 200)');
    });
});
