// One way to talk to a robot, whatever it is: its twin in the browser, a
// real board over MQTT (a thing, #147), or one on USB (Web Serial, #148).
// The control panel (#145) sends the same messages to each, and reads the
// same ones back, so what was tried on the twin is what the real one gets.
//
// Messages are JSON objects. Over MQTT each is one message on
// things/<ref>/in (to the thing) or things/<ref>/out (from it); over USB each
// is one line, newline-ended, at the link's baud rate.
import type { Ref } from 'vue';

/**
 * To a robot. `set` moves joints: a hinge's angle in degrees, a slide's
 * distance in mm, a wheel's speed from -1 (full back) to 1 (full ahead), each
 * by the joint's name in the design. Anything else is passed on as it is, for
 * a sketch or a workflow that knows what it means.
 */
export type ToRobot = {
    set?: Record<string, number>;
    [other: string]: unknown;
};

/**
 * From a robot. `joints` where they are now (as `set` measures them),
 * `sensors` each sensor's reading by its name in the design: a distance in
 * cm, a line 0 (light floor) or 1 (dark line), a touch 0/1, light 0 to 1.
 */
export type FromRobot = {
    joints?: Record<string, number>;
    sensors?: Record<string, number>;
    [other: string]: unknown;
};

export type LinkKind = 'twin' | 'thing' | 'usb';

export type LinkState = 'connecting' | 'open' | 'closed' | 'error';

export type Link = {
    kind: LinkKind;
    state: Ref<LinkState>;
    /** Why it is closed or in error, said for a person. */
    problem: Ref<string>;
    send: (message: ToRobot) => void;
    /** Hear each message; the function returned stops hearing. */
    listen: (hear: (message: FromRobot) => void) => () => void;
    close: () => void;
};

/** A line of a serial link as a message, or null when it isn't one. */
export const messageOf = (line: string): FromRobot | null => {
    const text = line.trim();

    if (!text.startsWith('{')) {
        return null;
    }

    try {
        const read = JSON.parse(text);

        return read && typeof read === 'object' && !Array.isArray(read)
            ? (read as FromRobot)
            : null;
    } catch {
        return null;
    }
};
