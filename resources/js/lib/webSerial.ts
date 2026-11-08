// Web Serial (Chrome and Edge on a computer): a board on USB, as much of it
// as the app uses -- the browser's own types aren't in TypeScript's.

export type SerialSignals = {
    dataTerminalReady?: boolean;
    requestToSend?: boolean;
};

export type SerialPortLike = {
    readable: ReadableStream<Uint8Array> | null;
    writable: WritableStream<Uint8Array> | null;
    open(options: { baudRate: number }): Promise<void>;
    close(): Promise<void>;
    setSignals(signals: SerialSignals): Promise<void>;
    getInfo?(): { usbVendorId?: number; usbProductId?: number };
    addEventListener?(type: 'disconnect', listener: () => void): void;
    removeEventListener?(type: 'disconnect', listener: () => void): void;
};

type Serial = {
    requestPort(options?: {
        filters?: { usbVendorId?: number; usbProductId?: number }[];
    }): Promise<SerialPortLike>;
};

/** The browser's Web Serial, where it has it. */
export const webSerial = (): Serial | null =>
    typeof navigator !== 'undefined' && 'serial' in navigator
        ? ((navigator as unknown as { serial: Serial }).serial ?? null)
        : null;

/** Whether this browser can reach a board on USB. */
export const canUseSerial = (): boolean => webSerial() !== null;

/**
 * A port asked for, in words for a person when it can't be: none chosen
 * gives null.
 */
export const askForPort = async (): Promise<SerialPortLike | null> => {
    const serial = webSerial();

    if (!serial) {
        throw new Error(
            'This browser can’t reach a board on USB: use Chrome or Edge on a computer.',
        );
    }

    try {
        return await serial.requestPort();
    } catch (error) {
        // Closed without choosing one
        if ((error as Error).name === 'NotFoundError') {
            return null;
        }

        throw error;
    }
};

/** On Linux, Chrome reaches a USB port only for a user in the dialout group. */
export const LINUX_PORTS =
    'On Linux, also check you may use it: run `sudo usermod -aG dialout $USER` in a terminal, then log out and back in.';

/** Why a port wouldn't open, said for a person. */
export const openProblem = (error: unknown): string =>
    (error as Error)?.name === 'InvalidStateError'
        ? 'That port is open already, here or in another tab.'
        : 'That port can’t be opened: close the Arduino IDE’s Serial Monitor, or anything else using it, and try again.' +
          (typeof navigator !== 'undefined' &&
          /Linux/.test(navigator.userAgent) &&
          !/Android/.test(navigator.userAgent)
              ? ` ${LINUX_PORTS}`
              : '');
