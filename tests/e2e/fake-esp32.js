// A pretend ESP32 on USB (#170), for tests: no real board in CI. It is a
// Web Serial port (open, close, setSignals, readable, writable) behind
// which sits, by turns:
//
// - its ROM bootloader, as esptool-js speaks to it in SLIP frames: it
//   answers its sync as the flasher stub does (so none is uploaded), says
//   GET_SECURITY_INFO isn't known (as an ESP32's ROM does), gives the
//   ESP32's magic number, and takes each compressed block it is sent,
//   keeping where each file went and what it came to;
// - once reset to run (RTS let go after flashing), the sketch Zyrenn made
//   for a thing, answering its serial commands: join, status, read, stop.
//
// Plain JavaScript with no imports, so a browser suite can load it with
// addInitScript and a unit test can import it. It puts `fakeEsp32` on
// globalThis; with globalThis.__fakeSerial set first ({ name }), it also
// stands in for navigator.serial, its requestPort giving this board.
(() => {
    const SLIP_END = 0xc0;
    const SLIP_ESC = 0xdb;
    const ESP32_MAGIC = 0x00f01d83;
    const CHIP_MAGIC_REG = 0x40001000;
    const OP = {
        SYNC: 0x08,
        READ_REG: 0x0a,
        FLASH_DEFL_BEGIN: 0x10,
        FLASH_DEFL_DATA: 0x11,
        FLASH_DEFL_END: 0x12,
        GET_SECURITY_INFO: 0x14,
    };

    const int32 = (bytes, at) =>
        (bytes[at] |
            (bytes[at + 1] << 8) |
            (bytes[at + 2] << 16) |
            (bytes[at + 3] << 24)) >>>
        0;

    const slip = (packet) => {
        const out = [SLIP_END];

        for (const byte of packet) {
            if (byte === SLIP_END) {
                out.push(SLIP_ESC, 0xdc);
            } else if (byte === SLIP_ESC) {
                out.push(SLIP_ESC, 0xdd);
            } else {
                out.push(byte);
            }
        }

        out.push(SLIP_END);

        return new Uint8Array(out);
    };

    const answer = (op, value = 0, data = [0, 0]) =>
        slip([
            0x01,
            op,
            data.length & 0xff,
            data.length >> 8,
            value & 0xff,
            (value >>> 8) & 0xff,
            (value >>> 16) & 0xff,
            (value >>> 24) & 0xff,
            ...data,
        ]);

    function makePort(options = {}) {
        const name = options.name ?? 'Bench';
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();
        const board = {
            // What was flashed: each file's offset, its size, and its compressed blocks
            flashed: [],
            // Every line the sketch was sent, as sent
            heard: [],
            wifi: null,
            resets: 0,
            // What happened, in order: "reset", "flash" (a file begun)
            events: [],
            opened: 0,
            baudRates: [],
        };
        let running = options.running ?? false;
        let controller = null;
        let open = false;
        let frame = null;
        let escaped = false;
        let text = '';
        let rts = false;

        const send = (bytes) => {
            if (open && controller) {
                controller.enqueue(bytes);
            }
        };
        const say = (line) => send(encoder.encode(`${line}\r\n`));

        const boot = () => {
            running = true;
            say('');
            say(`${name} ready. Type status.`);
            say(
                board.wifi
                    ? `wifi: joining "${board.wifi.name}"`
                    : 'wifi: no network yet. Type: join <name> | <password>',
            );
        };

        const command = (packet) => {
            const op = packet[1];
            const data = packet.slice(8);

            running = false;

            switch (op) {
                case OP.SYNC:
                    // The stub answers its sync with 0, eight times
                    for (let i = 0; i < 8; i++) {
                        send(answer(OP.SYNC, 0));
                    }

                    return;
                case OP.GET_SECURITY_INFO:
                    // Not an ESP32 ROM's: "invalid message", under another op
                    send(answer(0x00, 0, [1, 0x05]));

                    return;
                case OP.READ_REG:
                    send(
                        answer(
                            op,
                            int32(data, 0) === CHIP_MAGIC_REG ? ESP32_MAGIC : 0,
                        ),
                    );

                    return;
                case OP.FLASH_DEFL_BEGIN:
                    board.flashed.push({
                        offset: int32(data, 12),
                        size: int32(data, 0),
                        blocks: [],
                    });
                    board.events.push('flash');
                    send(answer(op));

                    return;
                case OP.FLASH_DEFL_DATA:
                    board.flashed
                        .at(-1)
                        ?.blocks.push(data.slice(16, 16 + int32(data, 0)));
                    send(answer(op));

                    return;
                default:
                    send(answer(op));
            }
        };

        const typed = (line) => {
            board.heard.push(line);

            if (!running) {
                return;
            }

            const join = /^join (.*?)\s*\|\s*(.*)$/.exec(line);

            if (join) {
                board.wifi = { name: join[1], password: join[2] };
                say(`wifi: joining "${join[1]}"`);
                setTimeout(() => {
                    say(
                        'zyrenn: found sahatsawatt-a-rog.local at 10.16.203.182',
                    );
                    say('zyrenn: logged in');
                }, 50);
            } else if (line === 'status') {
                say(
                    board.wifi
                        ? 'status: wifi joined 10.16.203.77, zyrenn logged in (state 0)'
                        : 'status: wifi not joined , zyrenn not logged in (state -1)',
                );
            } else if (line === 'read') {
                say('{"sensors":{"soil":41},"joints":{"relay":0}}');
            } else if (line === 'stop') {
                say('{"event":"stopped"}');
            } else if (line === 'forget') {
                board.wifi = null;
                say('wifi: forgotten');
            } else if (line) {
                say(
                    'commands: join <name> | <password>, status, read, stop, test <part>, forget',
                );
            }
        };

        const take = (bytes) => {
            for (const byte of bytes) {
                if (frame !== null) {
                    if (escaped) {
                        frame.push(byte === 0xdc ? SLIP_END : SLIP_ESC);
                        escaped = false;
                    } else if (byte === SLIP_ESC) {
                        escaped = true;
                    } else if (byte === SLIP_END) {
                        if (frame.length >= 8) {
                            command(new Uint8Array(frame));
                        }

                        frame = frame.length ? null : [];
                    } else {
                        frame.push(byte);
                    }
                } else if (byte === SLIP_END) {
                    frame = [];
                } else {
                    text += decoder.decode(new Uint8Array([byte]), {
                        stream: true,
                    });

                    if (text.endsWith('\n')) {
                        typed(text.replace(/\r?\n$/, ''));
                        text = '';
                    }
                }
            }
        };

        const port = {
            board,
            readable: null,
            writable: null,
            getInfo: () => ({ usbVendorId: 0x10c4, usbProductId: 0xea60 }),
            async open({ baudRate }) {
                if (open) {
                    const error = new Error('The port is already open.');
                    error.name = 'InvalidStateError';
                    throw error;
                }

                open = true;
                board.opened++;
                board.baudRates.push(baudRate);
                port.readable = new ReadableStream({
                    start: (c) => {
                        controller = c;
                    },
                });
                port.writable = new WritableStream({
                    write: (chunk) => take(chunk),
                });
            },
            async close() {
                open = false;

                try {
                    controller?.close();
                } catch {
                    // closed already
                }

                controller = null;
                port.readable = null;
                port.writable = null;
            },
            async setSignals(signals) {
                // RTS let go after being held: reset, and run what was flashed
                if ('requestToSend' in signals) {
                    if (rts && !signals.requestToSend) {
                        board.resets++;
                        board.events.push('reset');
                        // A real one prints once its sketch has started, a few tenths of a second on
                        setTimeout(boot, 400);
                    }

                    rts = signals.requestToSend;
                }
            },
            addEventListener() {},
            removeEventListener() {},
        };

        return port;
    }

    globalThis.fakeEsp32 = { makePort };

    if (globalThis.__fakeSerial && typeof navigator !== 'undefined') {
        const port = makePort(globalThis.__fakeSerial);
        globalThis.__fakeBoard = port.board;
        Object.defineProperty(navigator, 'serial', {
            configurable: true,
            value: {
                requestPort: async () => port,
                getPorts: async () => [port],
            },
        });
    }
})();
