// IFC's GlobalIds (#140): 128 bits written in 22 characters of IFC's own
// base 64, each made from a key and a salt so the same plan sent out again
// keeps its ids.

/** The 64 characters IFC writes a GlobalId in, six bits each. */
export const IFC_BASE64 =
    '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

/** A GUID (32 hex digits, dashes or not) as IFC's 22-character GlobalId. */
export function compressGuid(guid: string): string {
    const hex = guid.replace(/[^0-9a-f]/gi, '');

    if (hex.length !== 32) {
        throw new Error(`Not a GUID: ${guid}`);
    }

    const bytes = Array.from({ length: 16 }, (_, i) =>
        parseInt(hex.slice(i * 2, i * 2 + 2), 16),
    );
    const digits = (value: number, count: number) => {
        let out = '';

        for (let i = 0; i < count; i++) {
            out = IFC_BASE64[value % 64] + out;
            value = Math.floor(value / 64);
        }

        return out;
    };
    // The first byte in two characters, then each three bytes in four
    let out = digits(bytes[0], 2);

    for (let i = 1; i < 16; i += 3) {
        out += digits((bytes[i] << 16) + (bytes[i + 1] << 8) + bytes[i + 2], 4);
    }

    return out;
}

/** An IFC GlobalId back as the GUID's 32 hex digits. */
export function expandGuid(id: string): string {
    if (id.length !== 22) {
        throw new Error(`Not an IFC GlobalId: ${id}`);
    }

    const value = (chars: string) =>
        Array.from(chars).reduce((sum, char) => {
            const at = IFC_BASE64.indexOf(char);

            if (at < 0) {
                throw new Error(`Not an IFC GlobalId: ${id}`);
            }

            return sum * 64 + at;
        }, 0);
    const hex = (n: number, length: number) =>
        n.toString(16).padStart(length, '0');
    let out = hex(value(id.slice(0, 2)), 2);

    for (let i = 2; i < 22; i += 4) {
        out += hex(value(id.slice(i, i + 4)), 6);
    }

    return out;
}

/** 128 bits from a text, well mixed (cyrb128): the same text, the same bits. */
function hash128(text: string): number[] {
    let h1 = 1779033703;
    let h2 = 3144134277;
    let h3 = 1013904242;
    let h4 = 2773480762;

    for (let i = 0; i < text.length; i++) {
        const k = text.charCodeAt(i);
        h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
        h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
        h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
        h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }

    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    h1 ^= h2 ^ h3 ^ h4;
    h2 ^= h1;
    h3 ^= h1;
    h4 ^= h1;

    return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/**
 * A GlobalId for one thing in one plan: a GUID (RFC 9562 version 8, its bits
 * from the salt and the key) in IFC's 22 characters. The same salt and key
 * give the same id, so a plan sent out again keeps its ids.
 */
export function globalId(salt: string, key: string): string {
    const words = hash128(`${salt}\u0000${key}`);
    const bytes = words.flatMap((word) => [
        word >>> 24,
        (word >>> 16) & 255,
        (word >>> 8) & 255,
        word & 255,
    ]);
    bytes[6] = (bytes[6] & 0x0f) | 0x80;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    return compressGuid(
        bytes.map((b) => b.toString(16).padStart(2, '0')).join(''),
    );
}
