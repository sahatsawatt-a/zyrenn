// A thing's program written to an ESP32 on USB from the browser (#170), as
// the Arduino IDE does it, with Espressif's own esptool-js: the board reset
// into its bootloader by its DTR and RTS lines, the flasher stub run, each
// file the server compiled (bootloader, partition table, boot switch, the
// program) written compressed at its offset, and the board reset to run it.
//
// It takes a SerialPortLike, so a test can stand a pretend board behind it
// (tests/e2e/fake-esp32.js).
import { ESPLoader, Transport } from 'esptool-js';
import type { SerialPortLike } from '@/lib/webSerial';

/** A file of an ESP32's, where it goes in its flash, as the server gives it (base64). */
export type FirmwareFile = { offset: number; name: string; data: string };

export type EspFlashOptions = {
    /** So many bytes of all of them written. */
    onProgress?: (done: number, total: number) => void;
    /** What esptool says as it goes: the chip, its MAC, each file. */
    onSay?: (line: string) => void;
    /** How fast it writes once the stub runs; 115200 is the ROM's. */
    baudRate?: number;
};

export const bytesOf = (base64: string): Uint8Array =>
    Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

/** Writes the files and resets the board to run them; the port is left closed. */
export async function flashEsp32(
    port: SerialPortLike,
    files: FirmwareFile[],
    options: EspFlashOptions = {},
): Promise<void> {
    const fileArray = files.map((file) => ({
        address: file.offset,
        data: bytesOf(file.data),
    }));
    const sizes = fileArray.map((file) => file.data.length);
    const total = sizes.reduce((sum, size) => sum + size, 0);
    const say = (text: string) => options.onSay?.(text.trimEnd());
    const transport = new Transport(
        port as unknown as ConstructorParameters<typeof Transport>[0],
        false,
    );
    const loader = new ESPLoader({
        transport,
        baudrate: options.baudRate ?? 460800,
        romBaudrate: 115200,
        terminal: { clean: () => {}, write: say, writeLine: say },
    });

    try {
        await loader.main();
        await loader.writeFlash({
            fileArray,
            flashMode: 'keep',
            flashFreq: 'keep',
            flashSize: 'keep',
            eraseAll: false,
            compress: true,
            // Each file's share, as esptool counts it (compressed bytes sent of all of its)
            reportProgress: (index, written, of) =>
                options.onProgress?.(
                    sizes.slice(0, index).reduce((sum, size) => sum + size, 0) +
                        Math.round(
                            sizes[index] * Math.min(1, of ? written / of : 1),
                        ),
                    total,
                ),
        });
        // Reset to run it, as Python's esptool does: IO0 high (DTR off), EN held
        // low by RTS, then let go. (esptool-js 0.7's own hard reset only lets
        // RTS go, which doesn't reset a board whose RTS wasn't held.)
        await loader.after('no_reset_stub');
        await transport.setDTR(false);
        await transport.setRTS(true);
        await new Promise((resolve) => setTimeout(resolve, 100));
        await transport.setRTS(false);
    } finally {
        await transport.disconnect().catch(() => {});
    }
}
