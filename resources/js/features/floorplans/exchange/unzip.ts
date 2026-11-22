// A zip read in the page: its files by name, each stored or deflated (the two
// ways every zip tool writes), the deflated ones inflated by the browser's own
// DecompressionStream (Node has it too). lib/zip.ts writes; this reads.

/** The files a zip holds, by name: each one's bytes, inflated when asked for. */
export async function unzip(
    bytes: Uint8Array,
): Promise<Map<string, () => Promise<Uint8Array>>> {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // The end record is in the last 64 KiB (after it only a comment)
    let end = -1;

    for (
        let at = bytes.length - 22;
        at >= Math.max(0, bytes.length - 65557);
        at--
    ) {
        if (view.getUint32(at, true) === 0x06054b50) {
            end = at;
            break;
        }
    }

    if (end < 0) {
        throw new Error('That isn’t a zip file.');
    }

    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    const files = new Map<string, () => Promise<Uint8Array>>();
    const decoder = new TextDecoder();

    for (let i = 0; i < count; i++) {
        if (view.getUint32(at, true) !== 0x02014b50) {
            throw new Error('That zip is damaged.');
        }

        const method = view.getUint16(at + 10, true);
        const size = view.getUint32(at + 20, true);
        const nameLength = view.getUint16(at + 28, true);
        const extraLength = view.getUint16(at + 30, true);
        const commentLength = view.getUint16(at + 32, true);
        const local = view.getUint32(at + 42, true);
        const name = decoder.decode(
            bytes.subarray(at + 46, at + 46 + nameLength),
        );
        const start =
            local +
            30 +
            view.getUint16(local + 26, true) +
            view.getUint16(local + 28, true);
        const data = bytes.subarray(start, start + size);

        files.set(name, async () => {
            if (method === 0) {
                return data;
            }

            if (method !== 8) {
                throw new Error(
                    `${name} is packed in a way this can't unpack.`,
                );
            }

            const stream = new Blob([data as Uint8Array<ArrayBuffer>])
                .stream()
                .pipeThrough(new DecompressionStream('deflate-raw'));

            return new Uint8Array(await new Response(stream).arrayBuffer());
        });
        at += 46 + nameLength + extraLength + commentLength;
    }

    return files;
}
