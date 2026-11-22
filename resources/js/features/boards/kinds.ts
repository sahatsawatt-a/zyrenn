// What each kind of board has, in one place. They share one engine, and each is
// a feature of its own: it offers the tools useful to it and not the rest. What
// is already on a board keeps all it has, whichever tool drew it; this only says
// what can be picked up to draw more.
import type { Tool } from './model/items';
import { symbolOf } from './circuit/symbols';

export type BoardKind =
    | 'board'
    | 'presentation'
    | 'prototype'
    | 'cad'
    | 'circuit'
    | 'floor_plan';

export type KindTools = {
    // What can be picked up to draw with
    offers: (tool: Tool) => boolean;
    // New slide, Present, a frame's slide settings and a slide's notes
    slides: boolean;
    // Diagrams to start from
    templates: boolean;
    pictures: boolean;
    videos: boolean;
    // The hand-drawn look
    sketch: boolean;
    // A whole look put on the board at once; on a laser drawing colours say what
    // the laser does, so it hasn't one
    restyle: boolean;
};

const isSymbol = (tool: Tool) => tool.startsWith('symbol:');

const among =
    (...tools: Tool[]) =>
    (tool: Tool) =>
        tools.includes(tool);

export const KINDS: Record<BoardKind, KindTools> = {
    // The general one: everything, what is specialist folded away in its flyout
    board: {
        offers: () => true,
        slides: true,
        templates: true,
        pictures: true,
        videos: true,
        sketch: true,
        restyle: true,
    },
    // Slides: no parts of a circuit to wire
    presentation: {
        offers: (tool) => !isSymbol(tool),
        slides: true,
        templates: false,
        pictures: true,
        videos: true,
        sketch: true,
        restyle: true,
    },
    // Screens, played in Play rather than presented; drawn, not written out
    prototype: {
        offers: (tool) => !isSymbol(tool) && tool !== 'math',
        slides: false,
        // Its own: the UI kit's screens and parts to start from
        templates: true,
        pictures: true,
        videos: true,
        sketch: false,
        restyle: true,
    },
    // Lines a laser follows. Its sheet is its one frame, and a note, a connector,
    // a formula or a video is nothing to cut
    cad: {
        offers: (tool) =>
            !isSymbol(tool) &&
            !['sticky', 'arrow', 'frame', 'math'].includes(tool),
        slides: false,
        templates: false,
        pictures: true,
        videos: false,
        sketch: false,
        restyle: false,
    },
    // A house drawn to scale: its walls, doors, rooms and furniture come from
    // the plan's own tools (features/floorplans); of the board's only picking,
    // words and a picture to trace over -- nothing a house is not drawn with
    floor_plan: {
        offers: among('select', 'text'),
        slides: false,
        templates: false,
        pictures: true,
        videos: false,
        sketch: false,
        restyle: false,
    },
    // Parts as they look, and the wires between them
    circuit: {
        offers: (tool) =>
            among('select', 'arrow')(tool) ||
            (isSymbol(tool) && !!symbolOf(tool.slice(7))?.real),
        slides: false,
        templates: false,
        pictures: false,
        videos: false,
        sketch: false,
        restyle: false,
    },
};

/** Which kind a board is, from what its page was given. */
export const kindOf = (board: {
    kind?: string | null;
    prototype?: unknown;
    cad?: unknown;
    circuit?: boolean;
    plan?: unknown;
}): BoardKind => {
    if (board.plan || board.kind === 'floor_plan') {
        return 'floor_plan';
    }

    if (board.circuit) {
        return 'circuit';
    }

    if (board.cad) {
        return 'cad';
    }

    if (board.prototype) {
        return 'prototype';
    }

    return board.kind === 'presentation' ? 'presentation' : 'board';
};
