// A board's frames made into a deck: one look for every slide (a theme of a
// few colours and two typefaces), a header and footer written on each, the
// slide's number, and slides laid out from a layout. One list
// (lib/deck.json) holds the themes and layouts, read here and by the server
// (App\Support\Board\Deck), so a slide is laid out the same wherever it is
// asked for.
import type { ComputedRef, InjectionKey } from 'vue';
import { computed, inject, provide } from 'vue';
import type { Across } from '@/features/boards/model/slides';
import library from '@/features/boards/lib/deck.json';
import { boundsOf } from '../model/geometry';
import type { FontFamily, Item } from '../model/items';
import { isConnector, makeItem } from '../model/items';

/** A colour: one of the theme's by its name, or as written ("#0d9488"). */
type Tone = string;

/** A fill: one colour, or a straight blend from one to another at an angle (0 up, 90 right). */
export type ArtFill = Tone | { from: Tone; to: Tone; angle?: number };

/** Where a blend begins and ends across a box: its line through the middle, corner to corner as it leans. */
export const blendEnds = (
    fill: Exclude<ArtFill, string>,
    [x, y, w, h]: number[],
) => {
    const turn = ((fill.angle ?? 180) * Math.PI) / 180;
    const [dx, dy] = [Math.sin(turn), -Math.cos(turn)];
    const reach = Math.abs((w / 2) * dx) + Math.abs((h / 2) * dy);

    return {
        x1: x + w / 2 - dx * reach,
        y1: y + h / 2 - dy * reach,
        x2: x + w / 2 + dx * reach,
        y2: y + h / 2 + dy * reach,
    };
};

/**
 * One piece of a master's art, in a 960 x 540 frame's units: a box, a
 * circle, a line (with a pad at each end, for a circuit's traces), a grid
 * over the whole slide, or dots over an area.
 */
export type ArtPiece = {
    rect?: [number, number, number, number];
    circle?: [number, number, number];
    line?: number[];
    grid?: number;
    dots?: number;
    area?: [number, number, number, number];
    r?: number;
    radius?: number;
    fill?: ArtFill;
    stroke?: Tone;
    width?: number;
    opacity?: number;
    pads?: boolean;
};

/** What a kind of slide looks like in a designed theme: its PowerPoint "master". */
export type SlideMaster = {
    background?: ArtFill;
    ink?: Tone;
    muted?: Tone;
    accent?: Tone;
    art?: ArtPiece[];
};

/** The title slide, a section's first slide, and every other. */
export type SlideKind = 'title' | 'section' | 'content';

export type DeckTheme = {
    id: string;
    label: string;
    // What a designed theme is like, said in its gallery
    about?: string;
    background: string;
    ink: string;
    muted: string;
    accent: string;
    // A second accent, for a designed theme's art
    accent2?: string;
    font: FontFamily;
    headingFont: FontFamily;
    // A designed theme's masters: each kind of slide's background, colours
    // and art, drawn under what is on it (FrameShape)
    masters?: Partial<Record<SlideKind, SlideMaster>>;
};

/**
 * What the board keeps (content.deck): a theme by its id, any of its colours
 * and typefaces said otherwise, and what is written on every slide. In a
 * header or footer {n} is the slide's number, {count} how many there are,
 * {section} the part of the deck it is in, {title} the board's title and
 * {slide} the slide's own.
 */
export type Deck = Partial<Omit<DeckTheme, 'id' | 'label'>> & {
    theme?: string;
    header?: string;
    footer?: string;
    numbers?: boolean;
    // Its slides kept laid out, as one row or so many to a row, whatever
    // is added or taken away (model/slides, arranged)
    arranged?: Across;
};

type Role = {
    fontSize?: number;
    font?: 'body' | 'heading';
    color?: 'ink' | 'muted' | 'accent';
    caps?: boolean;
    letterSpacing?: number;
    rich?: boolean;
};

type Part = {
    slot: string;
    role: string;
    x: number;
    y: number;
    width: number;
    height: number;
};

export type SlideLayout = {
    id: string;
    label: string;
    about: string;
    /** No header, footer or number on it: a title slide. */
    bare?: boolean;
    /** The slot whose words name the part of the deck it begins. */
    section?: string;
    parts: Part[];
};

export const DECK_THEMES = library.themes as DeckTheme[];
export const SLIDE_LAYOUTS = library.layouts as SlideLayout[];
const ROLES = library.roles as Record<string, Role>;
const PLACEHOLDERS = library.placeholders as Record<string, string>;
const FRAME = library.frame;

/** The words a slot is filled with when nothing is said for it. */
export const placeholderOf = (slot: string): string => PLACEHOLDERS[slot] ?? '';

/** A deck's colours and typefaces: its theme's, with what it says over them. */
export const deckLook = (deck: Deck | null | undefined): DeckTheme => {
    const theme =
        DECK_THEMES.find((one) => one.id === deck?.theme) ?? DECK_THEMES[0];
    const look = { ...theme };

    for (const key of [
        'background',
        'ink',
        'muted',
        'accent',
        'font',
        'headingFont',
    ] as const) {
        const value = deck?.[key];

        if (value) {
            (look as unknown as Record<string, string>)[key] = value;
        }
    }

    return look;
};

/**
 * Which kind a slide is: a bare one is the title slide; one beginning a
 * section is that section's divider when it is no more than a few words --
 * a section's first slide full of what it shows is drawn as any other.
 */
export const slideKind = (
    frame: Item,
    items: Item[] | null = null,
): SlideKind => {
    if (frame.bare) {
        return 'title';
    }

    if (!frame.section?.trim()) {
        return 'content';
    }

    const on = items
        ? items.filter((item) => item !== frame && onFrame(item, frame))
        : [];

    return on.length <= 3 && on.every((item) => item.kind === 'text')
        ? 'section'
        : 'content';
};

/** A fill's one colour: itself, or where its blend begins. */
const solidOf = (fill: ArtFill): Tone =>
    typeof fill === 'string' ? fill : fill.from;

/**
 * A kind of slide's colours: the deck's look, with its master's said over
 * it -- and what the deck says itself over both, as it is said on purpose.
 */
export const kindLook = (
    deck: Deck | null | undefined,
    kind: SlideKind,
): DeckTheme => {
    const look = deckLook(deck);
    const master = look.masters?.[kind];

    if (!master) {
        return look;
    }

    const own = (key: 'background' | 'ink' | 'muted' | 'accent') =>
        deck?.[key] ||
        (key === 'background'
            ? master.background && toned(solidOf(master.background), look)
            : master[key] && toned(master[key]!, look)) ||
        look[key];

    return {
        ...look,
        background: own('background'),
        ink: own('ink'),
        muted: own('muted'),
        accent: own('accent'),
    };
};

/** A tone in colours: the theme's own by its name, or as written. */
const toned = (tone: Tone, look: DeckTheme): string => {
    switch (tone) {
        case 'ink':
        case 'muted':
        case 'accent':
        case 'background':
            return look[tone];
        case 'accent2':
            return look.accent2 ?? look.accent;
        default:
            return tone;
    }
};

/** A master's art in colours: what a slide of that kind has drawn under it. */
export type SlideArt = {
    background: ArtFill | null;
    pieces: ArtPiece[];
};

/** A kind of slide's art in a deck, its colours worked out; null where its theme has none. */
export const artOf = (
    deck: Deck | null | undefined,
    kind: SlideKind,
): SlideArt | null => {
    const master = deckLook(deck).masters?.[kind];

    if (!master) {
        return null;
    }

    const look = kindLook(deck, kind);
    const fill = (value: ArtFill | undefined): ArtFill | undefined =>
        value === undefined
            ? undefined
            : typeof value === 'string'
              ? toned(value, look)
              : {
                    from: toned(value.from, look),
                    to: toned(value.to, look),
                    angle: value.angle,
                };

    return {
        // A background said over by the deck is that one colour
        background: deck?.background ? null : (fill(master.background) ?? null),
        pieces: (master.art ?? []).map((piece) => ({
            ...piece,
            fill: fill(piece.fill),
            stroke: piece.stroke ? toned(piece.stroke, look) : undefined,
        })),
    };
};

/** Whether a deck has anything written on its slides. */
export const writesOnSlides = (deck: Deck | null | undefined): boolean =>
    !!(deck?.header?.trim() || deck?.footer?.trim() || deck?.numbers);

/** The frames in the order they are presented: the board's order. */
const slidesOf = (items: Item[]) =>
    items.filter((item) => item.kind === 'frame' && !item.hidden);

/** {name}s in a header or footer, filled in; an unknown one is left be. */
export const filledIn = (template: string, values: Record<string, string>) =>
    template.replace(/\{(\w+)\}/g, (whole, name: string) =>
        name in values ? values[name] : whole,
    );

/** What is written on one slide, where its frame is. */
export type SlideDecor = {
    header: string;
    footer: string;
    number: string;
    /** A unit of the header's type, 1 on a 960 x 540 frame. */
    scale: number;
    /** The colour it is written in: the deck's muted one. */
    color: string;
    font: FontFamily;
    margin: number;
    /** What its theme draws under it, for its kind of slide; null for none. */
    art?: SlideArt | null;
};

/**
 * What each slide has written on it, by its frame's id: the header and
 * footer with their {names} filled in, and its number. A bare slide (a
 * title slide) has none, but is still counted.
 */
export const decorOf = (
    items: Item[],
    deck: Deck | null | undefined,
    title: string,
): Map<string, SlideDecor> => {
    const decor = new Map<string, SlideDecor>();
    const writes = writesOnSlides(deck);
    const designed = !!deckLook(deck).masters;

    if (!writes && !designed) {
        return decor;
    }

    const slides = slidesOf(items);
    const arts = new Map<SlideKind, SlideArt | null>();
    let section = '';

    slides.forEach((frame, index) => {
        section = frame.section?.trim() || section;

        const kind = slideKind(frame, items);
        const look = kindLook(deck, kind);

        if (!arts.has(kind)) {
            arts.set(kind, artOf(deck, kind));
        }

        const scale = frame.height / FRAME.height;
        const margin = FRAME.margin * (frame.width / FRAME.width);

        // A title slide is counted, and has its art, but nothing written on it
        if (frame.bare || !writes) {
            if (designed) {
                decor.set(frame.id, {
                    header: '',
                    footer: '',
                    number: '',
                    scale,
                    color: look.muted,
                    font: look.font,
                    margin,
                    art: arts.get(kind),
                });
            }

            return;
        }

        const values = {
            n: String(index + 1),
            count: String(slides.length),
            section,
            title,
            slide: frame.text?.trim() ?? '',
        };
        decor.set(frame.id, {
            header: filledIn(deck?.header ?? '', values).trim(),
            footer: filledIn(deck?.footer ?? '', values).trim(),
            number: deck?.numbers ? values.n : '',
            scale,
            color: look.muted,
            font: look.font,
            margin,
            art: arts.get(kind),
        });
    });

    return decor;
};

/** Where the next slide goes: to the right of the last, level with it. */
export const nextSlideAt = (items: Item[]): { x: number; y: number } => {
    const slides = items.filter((item) => item.kind === 'frame');

    if (!slides.length) {
        return { x: 0, y: 0 };
    }

    const last = slides.reduce((right, frame) =>
        boundsOf(frame).x + boundsOf(frame).width >
        boundsOf(right).x + boundsOf(right).width
            ? frame
            : right,
    );
    const box = boundsOf(last);

    return { x: box.x + box.width + 80, y: box.y };
};

/** How a part's words are set: its role's size, typeface and colour. */
const setIn = (role: Role, look: DeckTheme): Partial<Item> => ({
    fontSize: role.fontSize ?? 20,
    fontFamily: role.font === 'heading' ? look.headingFont : look.font,
    color: look[role.color ?? 'ink'],
    ...(role.caps ? { caps: true } : {}),
    ...(role.letterSpacing ? { letterSpacing: role.letterSpacing } : {}),
    rich: !!role.rich,
});

/**
 * A new slide laid out: its frame, in the deck's background, and an item
 * for each of the layout's parts, filled with what `slots` says for it or
 * with words to type over. A picture's part is a placeholder to put one in.
 */
export const slideOf = (
    layout: SlideLayout,
    at: { x: number; y: number },
    deck: Deck | null | undefined,
    slots: Record<string, string> = {},
): Item[] => {
    const look = kindLook(
        deck,
        layout.bare ? 'title' : layout.section ? 'section' : 'content',
    );
    const words = (slot: string) => slots[slot] ?? placeholderOf(slot);
    const named = slots.title ?? (layout.parts.length ? '' : layout.label);
    const frame: Item = {
        ...makeItem('frame', at.x, at.y),
        width: FRAME.width,
        height: FRAME.height,
        fill: look.background,
        text: named || layout.label,
        ...(layout.bare ? { bare: true } : {}),
        ...(layout.section ? { section: words(layout.section) } : {}),
    };

    const parts = layout.parts.map((part): Item => {
        const box = {
            x: at.x + part.x,
            y: at.y + part.y,
            width: part.width,
            height: part.height,
        };

        if (part.role === 'picture') {
            return {
                ...makeItem('rect', box.x, box.y),
                ...box,
                fill: 'transparent',
                stroke: look.muted,
                lineStyle: 'dashed',
                lineWidth: 1.5,
                text: words(part.slot),
                color: look.muted,
            };
        }

        return {
            ...makeItem('text', box.x, box.y),
            ...box,
            text: words(part.slot),
            ...setIn(ROLES[part.role] ?? {}, look),
        };
    });

    return [frame, ...parts];
};

/**
 * Whether an item's middle is on a frame -- a line's, halfway between its
 * ends: it has no place of its own.
 */
function onFrame(item: Item, frame: Item) {
    const box = boundsOf(item);
    const slide = boundsOf(frame);
    const ends = isConnector(item) && item.from && item.to;
    const x = ends ? (item.from!.x + item.to!.x) / 2 : box.x + box.width / 2;
    const y = ends ? (item.from!.y + item.to!.y) / 2 : box.y + box.height / 2;

    return (
        x >= slide.x &&
        x <= slide.x + slide.width &&
        y >= slide.y &&
        y <= slide.y + slide.height
    );
}

/**
 * Every slide in the deck's look, as changes by item id: each frame in its
 * background, and the words written straight on it in its typefaces and
 * colours -- a title (big words) in the heading typeface, a kicker (words
 * set in capitals) in the accent, the rest in the body typeface and ink.
 * Shapes, stickies and pictures keep their own colours: what was put on a
 * slide on purpose stays as it was.
 */
export const slidesRestyled = (
    items: Item[],
    deck: Deck | null | undefined,
): Map<string, Partial<Item>> => {
    const frames = items.filter((item) => item.kind === 'frame');
    const changes = new Map<string, Partial<Item>>();
    const lookOf = (frame: Item) => kindLook(deck, slideKind(frame, items));

    for (const frame of frames) {
        changes.set(frame.id, {
            fill: lookOf(frame).background,
            gradient: '',
            gradientStops: undefined,
        });
    }

    for (const item of items) {
        const frame =
            item.kind === 'frame' ? null : frames.find((f) => onFrame(item, f));

        if (!frame) {
            continue;
        }

        const look = lookOf(frame);

        if (item.kind === 'text') {
            const heading = item.fontSize >= 30;

            changes.set(item.id, {
                fontFamily: heading ? look.headingFont : look.font,
                color: item.caps ? look.accent : look.ink,
                colorTo: undefined,
            });

            continue;
        }

        // A line, or words on a see-through shape, that the new background
        // would swallow -- dark on dark, pale on pale -- in the slide's ink
        const change: Partial<Item> = {};
        const bare = !item.fill || item.fill === 'transparent';

        if (isConnector(item) && faint(item.stroke, look.background)) {
            change.stroke = look.ink;
        }

        if (
            (isConnector(item) || bare) &&
            item.text &&
            faint(item.color, look.background)
        ) {
            change.color = look.ink;
        }

        if (Object.keys(change).length) {
            changes.set(item.id, change);
        }
    }

    return changes;
};

/** How light a colour written #rgb or #rrggbb is, 0 to 1 (WCAG); null for any other. */
const lightness = (colour: string | undefined): number | null => {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour ?? '')?.[1];

    if (!hex) {
        return null;
    }

    const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex;
    const [r, g, b] = [0, 2, 4].map((at) => {
        const channel = Number.parseInt(full.slice(at, at + 2), 16) / 255;

        return channel <= 0.03928
            ? channel / 12.92
            : ((channel + 0.055) / 1.055) ** 2.4;
    });

    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Whether a colour would be hard to see on a background: less than 2.2 to 1 apart. */
const faint = (colour: string | undefined, background: string) => {
    const [a, b] = [lightness(colour), lightness(background)];

    return (
        a !== null &&
        b !== null &&
        (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) < 2.2
    );
};

const KEY: InjectionKey<ComputedRef<Map<string, SlideDecor>>> =
    Symbol('slide-decor');

/**
 * Gives every frame drawn below what is written on it (decorOf), for the
 * board whose items and deck these are -- or, for a slide drawn away from
 * the rest of its deck (the presenter's window), what the show worked out.
 */
export function provideDeck(
    items: () => Item[],
    deck: () => Deck | null | undefined,
    title: () => string,
    given: () => Record<string, SlideDecor> | null = () => null,
) {
    const decor = computed(() => {
        const worked = given();

        return worked
            ? new Map(Object.entries(worked))
            : decorOf(items(), deck(), title());
    });

    provide(KEY, decor);

    return decor;
}

/** What the slides of the board this is drawn on have written on them. */
export const useSlideDecor = () =>
    inject(
        KEY,
        computed(() => new Map<string, SlideDecor>()),
    );
