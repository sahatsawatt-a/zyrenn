// A design's build, in steps (#156): its parts in the order they go
// together -- what is made (printed, cut) first, the biggest of it to start
// with, then frames, boards, motors and servos, what fits on those (a horn,
// a wheel), each from the bottom up -- and the fasteners with the thing they
// hold: standoffs and inserts just before it, screws and nuts just after.
// Parts of the same library part at the same size go in one step, counted:
// "Fit the TT gear motors (2)", "Fit 4 × M3 × 10 hex standoffs".
import type { Part } from '../lang/evaluate';

export type Vec3 = [number, number, number];
export type Box = { min: Vec3; max: Vec3 };

/** What a part is to the build, in the order they go in. */
export type Role = 'made' | 'frame' | 'board' | 'motor' | 'piece' | 'fastener';

// As a robot is put together: its frame, then what moves it and what that
// turns (motors under the deck, their wheels), then the boards on top
const RANK: Record<Role, number> = {
    made: 0,
    frame: 1,
    motor: 2,
    piece: 3,
    board: 4,
    fastener: 5,
};

/** A library part as the guide needs it: null for one that is not. */
export type About = {
    title: string;
    group: string;
    /** Fits on another (a horn, a wheel). */
    piece: boolean;
    /** Its sizes as the library offers them: "M3 × 10". */
    sizes: { label: string; with: Record<string, number> }[];
} | null;

/** Groups whose parts hold others together. */
const FASTENERS = [
    'Screws and bolts',
    'Nuts and washers',
    'Standoffs and inserts',
];

/** Those that go in before the thing they hold: it sits on them. */
const UNDER = 'Standoffs and inserts';

/** A part of the design, ready to be put in a step. */
export type GuidePart = {
    name: string;
    line: number;
    role: Role;
    /** A library part's ref; null for one drawn in the design. */
    ref: string | null;
    sized: Record<string, number>;
    /** Its library title; its name made readable for one drawn. */
    title: string;
    /** "M3 × 10" for a fastener at a size, else "". */
    size: string;
    /** Goes in before what it holds (a standoff), not after (a screw). */
    under: boolean;
    /** How many its line makes: its repeats, twice for each mirror. */
    count: number;
    /** A box for each copy (fewer when copies are joined), in millimetres. */
    boxes: Box[];
};

export type Step = {
    key: string;
    title: string;
    role: Role;
    /** The parts it fits, by name. */
    parts: string[];
    /** How many things it fits, copies and all. */
    count: number;
};

/** How many of a part its line makes: its repeats, twice for each mirror. */
export const copiesOf = (part: Pick<Part, 'repeat' | 'mirror'>) =>
    part.repeat.reduce((all, each) => all * Math.max(1, each.count), 1) *
    2 ** part.mirror.length;

/** Short names said as letters: IR, USB, LED. */
const LETTERS: Record<string, string> = {
    ir: 'IR',
    usb: 'USB',
    led: 'LED',
    leds: 'LEDs',
    pcb: 'PCB',
    pcbs: 'PCBs',
    tt: 'TT',
    dc: 'DC',
    ic: 'IC',
    rgb: 'RGB',
    lcd: 'LCD',
    oled: 'OLED',
    pwm: 'PWM',
    esp32: 'ESP32',
    imu: 'IMU',
};

/** A part's name as words: "ir_posts" → "IR posts". */
export const readable = (name: string) =>
    name
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .split(' ')
        .map((word) => LETTERS[word.toLowerCase()] ?? word)
        .join(' ');

/** One of a thing as many: "TT gear motor" → "TT gear motors". */
export function plural(title: string): string {
    const [head, ...rest] = title.split(',');
    const words = head.trimEnd().split(' ');
    const last = words.at(-1) ?? '';
    const many = /(s|x|z|ch|sh)$/i.test(last)
        ? `${last}es`
        : /[^aeiou]y$/i.test(last)
          ? `${last.slice(0, -1)}ies`
          : `${last}s`;
    words[words.length - 1] = many;

    return [words.join(' '), ...rest].join(',');
}

/**
 * A title as it reads mid-sentence: "Hex standoff" → "hex standoff", "Ball
 * caster, CY-15A" → "ball caster, CY-15A"; a name kept as it is -- "Arduino
 * Uno R3", "TT gear motor".
 */
export const midSentence = (title: string) =>
    /^[A-Z][a-z-]+ [a-z]/.test(title)
        ? title[0].toLowerCase() + title.slice(1)
        : title;

const trimmed = (n: number) => String(Math.round(n * 100) / 100);

/** A fastener's size: the library's own label for it, else M d × length. */
export function sizeOf(about: About, sized: Record<string, number>): string {
    const keys = Object.keys(sized);

    if (!keys.length) {
        return '';
    }

    const offered = about?.sizes.find(
        (size) =>
            Object.keys(size.with).length === keys.length &&
            Object.entries(size.with).every(([k, v]) => sized[k] === v),
    );

    if (offered) {
        return offered.label;
    }

    if (sized.d !== undefined) {
        return [`M${trimmed(sized.d)}`, sized.length]
            .filter((v) => v !== undefined)
            .map((v) => (typeof v === 'number' ? trimmed(v) : v))
            .join(' × ');
    }

    return keys.map((k) => `${k} ${trimmed(sized[k])}`).join(', ');
}

/** What a library part is to the build, by its group. */
export function roleOf(about: About): Role {
    if (!about) {
        return 'made';
    }

    if (FASTENERS.includes(about.group)) {
        return 'fastener';
    }

    if (about.piece || about.group === 'Wheels and casters') {
        return 'piece';
    }

    if (about.group === 'Frames and brackets') {
        return 'frame';
    }

    if (
        about.group === 'Motors and servos' ||
        about.group === 'Bearings and shafts' ||
        about.group === 'Pulleys and gears'
    ) {
        return 'motor';
    }

    return 'board';
}

/**
 * A design's parts for the guide: each that is built into it (not a hole,
 * not a ghost), what it is and its copies' boxes. `about` says what a
 * library part is (null for a design of one's own, which is made); `title`
 * names a design of one's own used whole.
 */
export function guideParts(
    parts: Part[],
    boxes: Record<string, Box[]>,
    about: (ref: string) => About,
    title: (ref: string) => string | null = () => null,
): GuidePart[] {
    return parts
        .filter((part) => !part.hole && !part.ghost && boxes[part.name]?.length)
        .map((part) => {
            const shape = part.shape;
            const ref = shape.kind === 'component' ? shape.ref : null;
            const sized = (shape.kind === 'component' && shape.sized) || {};
            const known = ref ? about(ref) : null;
            const role = roleOf(known);

            return {
                name: part.name,
                line: part.line,
                role,
                ref,
                sized,
                title:
                    known?.title ?? (ref && title(ref)) ?? readable(part.name),
                size: role === 'fastener' ? sizeOf(known, sized) : '',
                under: known?.group === UNDER,
                count: copiesOf(part),
                boxes: boxes[part.name],
            };
        });
}

const lowest = (boxes: Box[]) => Math.min(...boxes.map((b) => b.min[2]));

const around = (boxes: Box[]): Box => ({
    min: [0, 1, 2].map((i) => Math.min(...boxes.map((b) => b.min[i]))) as Vec3,
    max: [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b.max[i]))) as Vec3,
});

const bulk = (box: Box) =>
    (box.max[0] - box.min[0]) *
    (box.max[1] - box.min[1]) *
    Math.max(box.max[2] - box.min[2], 0.1);

/** How much two boxes share, the first grown by `gap` all round: 0 apart. */
const shared = (a: Box, b: Box, gap = 0.5) =>
    [0, 1, 2].reduce(
        (all, i) =>
            all *
            Math.max(
                0,
                Math.min(a.max[i] + gap, b.max[i]) -
                    Math.max(a.min[i] - gap, b.min[i]),
            ),
        1,
    );

/**
 * How much of a fastener `own` is across `box`, seen down its length (its
 * longest side): 1 when a standoff stands wholly under a board, less when
 * it only grazes the side of what is beside it.
 */
const across = (own: Box, box: Box, gap = 0.5) => {
    const sizes = [0, 1, 2].map((i) => own.max[i] - own.min[i]);
    const along = sizes.indexOf(Math.max(...sizes));

    return [0, 1, 2]
        .filter((i) => i !== along)
        .reduce(
            (all, i) =>
                all *
                Math.min(
                    1,
                    Math.max(
                        0,
                        Math.min(own.max[i], box.max[i] + gap) -
                            Math.max(own.min[i], box.min[i] - gap),
                    ) / Math.max(sizes[i], 1e-6),
                ),
            1,
        );
};

type Building = {
    key: string;
    role: Role;
    parts: GuidePart[];
    boxes: Box[];
};

const countOf = (parts: GuidePart[]) =>
    parts.reduce((sum, part) => sum + part.count, 0);

function titleOf(step: Building, first: boolean): string {
    const [part] = step.parts;
    const count = countOf(step.parts);

    if (step.role === 'fastener') {
        const what = count > 1 ? plural(part.title) : part.title;

        return `Fit ${count} × ${[part.size, midSentence(what)].filter(Boolean).join(' ')}`;
    }

    // A part drawn in the design, by its name -- several in one step are
    // the same library part only, so one name says them
    const named = part.ref ? midSentence(part.title) : part.title;
    const what = count > 1 && part.ref ? plural(named) : named;
    const counted = count > 1 ? ` (${count})` : '';

    return first
        ? `Start with the ${what}${counted}`
        : `Fit the ${what}${counted}`;
}

/** The build, in steps. */
export function planSteps(parts: GuidePart[]): Step[] {
    // The parts that are not fasteners, by what they are: a library part
    // at one size is one step however many lines place it
    const steps = new Map<string, Building>();

    for (const part of parts.filter((p) => p.role !== 'fastener')) {
        const key = part.ref
            ? `${part.ref}|${JSON.stringify(part.sized)}`
            : `line:${part.name}`;
        const step = steps.get(key) ?? {
            key,
            role: part.role,
            parts: [],
            boxes: [],
        };
        step.parts.push(part);
        step.boxes.push(...part.boxes);
        steps.set(key, step);
    }

    const main = [...steps.values()];
    // What is made: the biggest of it first, the base the rest goes on
    const made = main.filter((step) => step.role === 'made');
    const base = made.reduce<Building | null>(
        (biggest, step) =>
            !biggest || bulk(around(step.boxes)) > bulk(around(biggest.boxes))
                ? step
                : biggest,
        null,
    );
    const firstLine = (step: Building) =>
        Math.min(...step.parts.map((p) => p.line));

    main.sort(
        (a, b) =>
            RANK[a.role] - RANK[b.role] ||
            Number(b === base) - Number(a === base) ||
            lowest(a.boxes) - lowest(b.boxes) ||
            firstLine(a) - firstLine(b),
    );

    // Each fastener with what it holds: of what it is in or on, seen down
    // its length -- not what it only grazes -- the one that goes in last. A
    // standoff between the deck and an Uno holds the Uno
    const before = new Map<Building, Building[]>();
    const after = new Map<Building, Building[]>();
    const loose: Building[] = [];
    const fastening = new Map<string, Building>();

    for (const part of parts
        .filter((p) => p.role === 'fastener')
        .sort((a, b) => a.line - b.line)) {
        const touches = (step: Building, strictly: boolean) =>
            step.boxes.some((box) =>
                part.boxes.some(
                    (own) =>
                        shared(own, box) > 0 &&
                        (!strictly || across(own, box) > 0.9),
                ),
            );
        // Nothing it is in or on: what it touches at all
        const holder =
            main.findLast((step) => touches(step, true)) ??
            main.findLast((step) => touches(step, false));
        const key = `${part.ref}|${JSON.stringify(part.sized)}|${holder?.key ?? ''}`;
        let step = fastening.get(key);

        if (!step) {
            step = { key, role: 'fastener', parts: [], boxes: [] };
            fastening.set(key, step);

            if (!holder) {
                loose.push(step);
            } else {
                const into = part.under ? before : after;
                into.set(holder, [...(into.get(holder) ?? []), step]);
            }
        }

        step.parts.push(part);
        step.boxes.push(...part.boxes);
    }

    const ordered = main.flatMap((step) => [
        ...(before.get(step) ?? []),
        step,
        ...(after.get(step) ?? []),
    ]);

    return [...ordered, ...loose].map((step, i) => ({
        key: step.key,
        title: titleOf(step, i === 0 && step === base),
        role: step.role,
        parts: step.parts.map((part) => part.name),
        count: countOf(step.parts),
    }));
}
