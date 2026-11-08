// An Intel HEX file -- what arduino-cli makes of a sketch -- laid into an
// ATmega328P's 32 KB of flash, as avr8js reads it: 16-bit words.

export const FLASH_BYTES = 0x8000;

export function loadHex(hex: string): Uint16Array {
    const flash = new Uint16Array(FLASH_BYTES / 2);
    const bytes = new Uint8Array(flash.buffer);

    readHex(hex, (at, data) => bytes.set(data, at));

    return flash;
}

/**
 * The program as bytes to write to a real chip, from its first byte to its
 * last; what the file leaves out between is 0xFF, as erased flash is.
 */
export function programOf(hex: string): Uint8Array {
    const bytes = new Uint8Array(FLASH_BYTES).fill(0xff);
    let end = 0;

    readHex(hex, (at, data) => {
        bytes.set(data, at);
        end = Math.max(end, at + data.length);
    });

    return bytes.slice(0, end);
}

/** Each data record of the file, by the byte it goes at. */
function readHex(hex: string, put: (at: number, data: Uint8Array) => void) {
    let base = 0;
    let ended = false;

    for (const [n, raw] of hex.split(/\r?\n/).entries()) {
        const line = raw.trim();

        if (!line) {
            continue;
        }

        if (!/^:([0-9A-Fa-f]{2})+$/.test(line)) {
            throw new Error(`Line ${n + 1} of the program is not Intel HEX`);
        }

        const record = Uint8Array.from(line.slice(1).match(/../g)!, (b) =>
            parseInt(b, 16),
        );
        const [count, high, low, type] = record;

        if (
            record.length !== count + 5 ||
            record.reduce((sum, b) => (sum + b) & 0xff, 0) !== 0
        ) {
            throw new Error(`Line ${n + 1} of the program is damaged`);
        }

        const data = record.subarray(4, 4 + count);

        switch (type) {
            case 0x00: {
                const at = base + ((high << 8) | low);

                if (at + count > FLASH_BYTES) {
                    throw new Error('The program is bigger than the chip');
                }

                put(at, data);
                break;
            }
            case 0x01:
                ended = true;
                break;
            case 0x02:
                base = ((data[0] << 8) | data[1]) << 4;
                break;
            case 0x04:
                base = ((data[0] << 8) | data[1]) << 16;
                break;
            // 0x03 and 0x05 say where to start, which is always 0 on this chip
        }

        if (ended) {
            break;
        }
    }

    if (!ended) {
        throw new Error('The program ends too soon');
    }
}
