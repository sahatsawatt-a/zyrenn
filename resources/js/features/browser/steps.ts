// The steps a browser check is made of -- the same few a browser suite takes
// (tests/e2e) and a tour of the app plays: open a page, click, type, press a
// key, expect to see something, take a picture. A target is whatever a person
// would go by: a button's or link's words, a field's label or placeholder, or
// words on the page.

export type StepKind =
    | 'open'
    | 'click'
    | 'hover'
    | 'type'
    | 'paste'
    | 'choose'
    | 'upload'
    | 'press'
    | 'back'
    | 'scroll'
    | 'see'
    | 'gone'
    | 'address'
    | 'shot'
    | 'down'
    | 'move'
    | 'up'
    | 'drag'
    // A device check's own: open an app, install one, clear its data, set the device
    | 'launch'
    | 'install'
    | 'clear'
    | 'set';

export type Step = {
    // Its own lasting id, so its history follows it through edits
    id?: string;
    do: StepKind;
    url?: string;
    target?: string;
    text?: string;
    key?: string;
    // Where a thing with no words was picked from on the page, to find it by
    selector?: string;
    // Which of those sharing its name it is: the 3rd "Add to cart"
    nth?: number | string;
    // The frame of the page it is in -- a card form, an embedded sign-up
    frame?: string;
    // The Drive file a step adds to the page (its ref_id); `text` its name
    file?: string;
    // What its writer tells whoever watches it: a demo video's caption
    note?: string;
    // How long a demo video stays on it, in seconds: its note's hold, or its pause
    wait?: number | string | null;
    // How long it waits for the site before it fails, in seconds: in place of its suite's step limit
    timeout?: number | string | null;
    // Done in a demo but left out of its film (setting it up): no caption, no pause, cut out
    unfilmed?: boolean | string | null;
    // Holding the pointer (down, move, up, drag) -- see BrowserCheck::stepRules.
    // Where in the thing it is pressed, or a move ends: "0.2,0.3" of its box
    at?: string;
    // What a drag is dropped on
    onto?: string;
    motion?: Motion;
    // "0.2,0.3 0.5,0.8 500ms 0.8,0.3": of the thing's box, or pixels with none
    points?: string;
    // SVG path data, 0,0 where it is pressed
    path?: string;
    units?: 'px' | 'box';
    // Pixels on: "120,-40"
    by?: string;
    // Seconds the move takes
    duration?: number | string | null;
    // Held until it lets go: "Shift", "Alt+Shift"
    keys?: string;
    button?: 'left' | 'right' | 'middle';
    clicks?: number | string | null;
    pointer?: 'mouse' | 'pen' | 'touch';
};

/** How a move goes: straight through its points, a curve through them, or a path. */
export type Motion = 'straight' | 'curve' | 'path';

export type StepField = 'url' | 'target' | 'text' | 'key' | 'file';

/** What a step is for: doing something on the page, or checking it -- or, on a device, to the device. */
export type StepGroup = 'do' | 'expect' | 'other' | 'device';

export const KINDS: Record<
    StepKind,
    {
        label: string;
        fields: StepField[];
        placeholder?: string;
        group: StepGroup;
        // What its second box asks for
        textLabel?: string;
        // Its first box's hint on a device, where there is a screen, not a page
        onDevice?: string;
    }
> = {
    open: {
        label: 'Open a page',
        fields: ['url'],
        placeholder: 'https://…',
        group: 'do',
    },
    click: {
        label: 'Click',
        fields: ['target'],
        placeholder: 'A button, a link, or words on the page',
        group: 'do',
        onDevice: 'A button, or words on the screen',
    },
    hover: {
        label: 'Point at',
        fields: ['target'],
        placeholder: 'What to hold the pointer over: a menu, a picture',
        group: 'do',
    },
    type: {
        label: 'Type into',
        fields: ['target', 'text'],
        placeholder: "A field's label or placeholder",
        group: 'do',
        textLabel: 'What to type',
        onDevice: "A field's label or hint",
    },
    // As the clipboard would: a page that reacts to a paste sees one
    paste: {
        label: 'Paste',
        fields: ['target', 'text'],
        placeholder: 'Where to click first, or leave empty for the caret',
        group: 'do',
        textLabel: 'What to paste',
    },
    choose: {
        label: 'Choose from a list',
        fields: ['target', 'text'],
        placeholder: "The list's label, or what it shows now",
        group: 'do',
        textLabel: 'The option to choose',
    },
    upload: {
        label: 'Add a file',
        fields: ['target', 'file'],
        placeholder: 'The file field, or the button that asks for one',
        group: 'do',
    },
    press: { label: 'Press a key', fields: ['key'], group: 'do' },
    back: { label: 'Go back', fields: [], group: 'do' },
    scroll: {
        label: 'Scroll',
        fields: ['target'],
        placeholder: 'What to scroll to, or leave empty for a screen down',
        group: 'do',
        onDevice: 'What to scroll to, or leave empty for a screen down',
    },
    drag: {
        label: 'Drag',
        fields: ['target'],
        placeholder: 'What to press on: a card, a slider, a canvas',
        group: 'do',
    },
    down: {
        label: 'Press and hold',
        fields: ['target'],
        placeholder: 'What to press on: a canvas, a card',
        group: 'do',
    },
    move: {
        label: 'Move the pointer',
        fields: ['target'],
        placeholder: 'The thing its points are in (or none)',
        group: 'do',
    },
    up: { label: 'Let go', fields: [], group: 'do' },
    see: {
        label: 'Expect to see',
        fields: ['target'],
        placeholder: 'Words that should be on the page',
        group: 'expect',
        onDevice: 'Words that should be on the screen',
    },
    gone: {
        label: 'Expect not to see',
        fields: ['target'],
        placeholder: 'Words that should be gone: an error, "Loading…"',
        group: 'expect',
    },
    address: {
        label: 'Expect the address to have',
        fields: ['text'],
        placeholder: 'Part of the address, e.g. /thank-you',
        group: 'expect',
        textLabel: 'Part of the address',
    },
    shot: { label: 'Take a picture', fields: [], group: 'other' },
    launch: {
        label: 'Open an app',
        fields: ['text'],
        placeholder: 'Its package, e.g. com.example.app',
        group: 'device',
        textLabel: "The app's package",
    },
    install: { label: 'Install an app', fields: ['file'], group: 'device' },
    clear: {
        label: "Clear an app's data",
        fields: ['text'],
        placeholder: 'Its package, e.g. com.example.app',
        group: 'device',
        textLabel: "The app's package",
    },
    set: {
        label: 'Set the device',
        fields: ['target', 'text'],
        group: 'device',
    },
};

export const GROUPS: Record<StepGroup, string> = {
    device: 'The device',
    do: 'Do on the page',
    expect: 'Expect',
    other: 'Other',
};

/** The steps a device does (DeviceCheck::KINDS): its own, and the browser's that make sense on a screen. */
export const DEVICE_KINDS: StepKind[] = [
    'launch',
    'install',
    'clear',
    'set',
    'click',
    'type',
    'scroll',
    'back',
    'press',
    'see',
    'gone',
    'shot',
];

/** What a "set" step sets, and what each may be set to (DeviceCheck::SETTINGS). */
export const SETTINGS: Record<
    string,
    { label: string; to: Record<string, string> }
> = {
    airplane: { label: 'Airplane mode', to: { on: 'On', off: 'Off' } },
    wifi: { label: 'Wi-Fi', to: { on: 'On', off: 'Off' } },
    rotation: {
        label: 'Screen turned',
        to: { portrait: 'Portrait', landscape: 'Landscape', auto: 'By itself' },
    },
    width: {
        label: 'Screen width',
        to: { phone: "A phone's width", reset: 'Its own width' },
    },
    touches: { label: 'Taps shown', to: { on: 'On', off: 'Off' } },
};

/** The keys a device can press. */
export const DEVICE_KEYS = [
    'Enter',
    'Back',
    'Home',
    'Tab',
    'Escape',
    'Backspace',
    'Space',
    'ArrowDown',
    'ArrowUp',
];

export const KEYS = [
    'Enter',
    'Tab',
    'Escape',
    'Backspace',
    'ArrowDown',
    'ArrowUp',
    'Space',
];

/**
 * How long a demo video stays on a step left to itself, in seconds: its
 * note's hold (3 s to 8 s by its length), or the steady pace's pause --
 * none after a step nothing is seen to happen in (check.mjs).
 */
export function lingers(step: Step): number {
    if (step.note?.trim()) {
        return (
            Math.min(
                8000,
                Math.max(3000, 1500 + 15 * step.note.trim().length),
            ) / 1000
        );
    }

    return ['see', 'gone', 'address', 'shot'].includes(step.do) ? 0 : 1.15;
}

/** A new step's own id: a few letters and digits, as the server keeps them. */
export const stepId = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
        'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(byte % 36),
    ).join('');
