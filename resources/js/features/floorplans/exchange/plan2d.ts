// One storey drawn as an architect's plan, in marks both the DXF and the
// printed sheet (SVG) are written from: the walls cut through (joined, with
// their doorways and windows cut out), each door as its leaf and its swing,
// each window as three lines across its wall, each room's name and area,
// the furniture's outlines from the catalogue's looks, the stairs with their
// treads and an arrow up, and the house's dimension chains outside it. Each
// mark is on a layer named as the US National CAD Standard (AIA) names them.
//
// Marks are in board units (centimetres, y down); words and the dimensions'
// ticks and gaps are sized for the paper at a scale (2.5 mm text is 250 mm
// at 1:100), so the marks are made for the scale they will be printed at.
import { loadManifold } from '@/features/designs/engine/manifold';
import { lookOf, pieceOf } from '../furniture';
import type { Look } from '../furniture';
import type { Polygon, RoomShape } from '../geometry';
import {
    area,
    inside,
    openingBox,
    storeyShape,
    wallOutlines,
} from '../geometry';
import type {
    Furniture,
    Opening,
    PlanItem,
    PlanSettings,
    Point,
    Stair,
    Storey,
    Wall,
} from '../model';
import {
    MAX_RISER,
    clampAt,
    leftOf,
    piecesOn,
    pointAlong,
    settingsOf,
} from '../model';
import { cornersOf, middleOf, turn } from './common';

/** The layers a plan is drawn on (AIA / US National CAD Standard names). */
export const LAYERS = {
    'A-WALL': 'Walls, cut',
    'A-DOOR': 'Doors and their swings',
    'A-GLAZ': 'Windows',
    'A-AREA': 'Room outlines',
    'A-AREA-IDEN': 'Room names and areas',
    'A-FURN': 'Furniture',
    'A-FLOR-FIXT': 'Fixtures: sanitary and kitchen',
    'A-FLOR-STRS': 'Stairs',
    'A-ANNO-DIMS': 'Dimensions',
    'A-ANNO-NOTE': 'Notes',
} as const;

export type Layer = keyof typeof LAYERS;

export type Mark =
    | {
          type: 'poly';
          layer: Layer;
          points: Point[];
          closed: boolean;
          fill?: boolean;
      }
    /** An arc from `start` round to `end`, degrees on the board (y down, so clockwise on screen). */
    | {
          type: 'arc';
          layer: Layer;
          centre: Point;
          radius: number;
          start: number;
          end: number;
      }
    /** Words with their middle at `at`, `size` tall, turned `angle` degrees clockwise on screen. */
    | {
          type: 'text';
          layer: Layer;
          at: Point;
          text: string;
          size: number;
          align: 'left' | 'center' | 'right';
          angle: number;
          bold?: boolean;
      };

/** The line every plan this app draws carries. */
export const DISCLAIMER =
    'For planning only — not checked for structure, regulations or cost.';

/** A storey's shapes, worked out once and drawn at any scale. */
export type StoreyDrawing = {
    storey: Storey;
    settings: PlanSettings;
    /** The walls joined with their openings cut out: outer edges and holes, to fill even-odd. */
    walls: Polygon[];
    rooms: RoomShape[];
    /** The storey's footprint (its outside walls' outer faces), for the dimensions. */
    footprint: Polygon[];
    /** Square board units inside the outside walls' outer faces. */
    gross: number;
    pieces: ReturnType<typeof piecesOn>;
};

/** One storey of a plan made into the shapes it is drawn with. */
export async function drawStorey(
    items: PlanItem[],
    saved: Partial<PlanSettings>,
    storeyId?: string,
): Promise<StoreyDrawing> {
    const settings = settingsOf(saved);
    const storey =
        settings.storeys.find((s) => s.id === storeyId) ?? settings.storeys[0];
    const pieces = piecesOn(items, storey.id);
    const wasm = await loadManifold();
    const shape = storeyShape(wasm, pieces);
    const made: { delete(): void }[] = [];
    const keep = <T extends { delete(): void }>(one: T) => (
        made.push(one),
        one
    );
    const section = (polygon: Polygon) =>
        keep(
            wasm.CrossSection.ofPolygons(
                [polygon.map((p) => [p.x, p.y] as [number, number])],
                'NonZero',
            ),
        );

    try {
        const outlines = [...wallOutlines(pieces.walls).values()].filter(
            (polygon) => area(polygon) > 0.5,
        );
        const holes = pieces.openings.flatMap((opening) => {
            const wall = pieces.walls.find((w) => w.id === opening.plan.wall);

            return wall ? [openingBox(wall.plan, opening.plan, 1)] : [];
        });
        let walls: Polygon[] = [];

        if (outlines.length) {
            let joined = keep(wasm.CrossSection.union(outlines.map(section)));

            if (holes.length) {
                joined = keep(
                    joined.subtract(
                        keep(wasm.CrossSection.union(holes.map(section))),
                    ),
                );
            }

            walls = joined
                .toPolygons()
                .map((points) =>
                    (points as [number, number][]).map(([x, y]) => ({ x, y })),
                )
                .filter((polygon) => polygon.length >= 3);
        }

        return {
            storey,
            settings,
            walls,
            rooms: shape.rooms,
            footprint: shape.footprint,
            gross: shape.gross,
            pieces,
        };
    } finally {
        made.forEach((one) => one.delete());
    }
}

const add = (p: Point, q: Point, k = 1): Point => ({
    x: p.x + q.x * k,
    y: p.y + q.y * k,
});
const angleOf = (v: Point) => (Math.atan2(v.y, v.x) * 180) / Math.PI;

/** An arc of a quarter turn or less between two directions from a centre, the short way round. */
function swing(
    layer: Layer,
    centre: Point,
    radius: number,
    from: Point,
    to: Point,
): Mark {
    let start = angleOf(from);
    let end = angleOf(to);

    if ((((end - start) % 360) + 360) % 360 > 180) {
        [start, end] = [end, start];
    }

    return { type: 'arc', layer, centre, radius, start, end };
}

/** A door's marks: its leaves open a quarter, with their swings; sliding and folding ones as they move. */
function doorMarks(wall: Wall, opening: Opening): Mark[] {
    const part = opening.plan;
    const toSide = leftOf(wall.plan);
    const s = part.side === 'left' ? toSide : { x: -toSide.x, y: -toSide.y };
    const at = clampAt(wall.plan, part.width, part.at);
    const half = wall.plan.thickness / 2;
    const w = part.width;
    // The jambs where they meet the face it opens to
    const faceA = add(pointAlong(wall.plan, at - w / 2), s, half);
    const faceB = add(pointAlong(wall.plan, at + w / 2), s, half);
    const [hinge, other] = part.hinge === 'a' ? [faceA, faceB] : [faceB, faceA];
    const across = (p: Point, q: Point) => ({ x: q.x - p.x, y: q.y - p.y });
    const unitOf = (v: Point) => {
        const l = Math.hypot(v.x, v.y) || 1;

        return { x: v.x / l, y: v.y / l };
    };
    const leaf = (from: Point, toward: Point, width: number): Mark[] => [
        {
            type: 'poly',
            layer: 'A-DOOR',
            points: [from, add(from, s, width)],
            closed: false,
        },
        swing('A-DOOR', from, width, across(from, toward), s),
    ];
    // A panel lying along the wall, a few centimetres thick
    const panel = (from: number, to: number, off: number): Mark => {
        const p = pointAlong(wall.plan, from);
        const q = pointAlong(wall.plan, to);

        return {
            type: 'poly',
            layer: 'A-DOOR',
            points: [
                add(p, s, off),
                add(q, s, off),
                add(q, s, off + 3),
                add(p, s, off + 3),
            ],
            closed: true,
        };
    };

    switch (part.style) {
        case 'double':
            return [...leaf(faceA, faceB, w / 2), ...leaf(faceB, faceA, w / 2)];
        case 'sliding': {
            // Slid half open towards its hinge side
            const shift = (part.hinge === 'a' ? -1 : 1) * (w / 2);

            return [
                panel(at - w / 2 + shift, at + w / 2 + shift, half),
                panel(at - w / 2, at + w / 2, -1.5),
            ];
        }
        case 'double-sliding':
            return [
                panel(at - w / 2 - 2, at + 2, half),
                panel(at - 2, at + w / 2 + 2, half - 3),
            ];
        case 'folding': {
            // Two leaves folded halfway in a zigzag from the hinge
            const u = unitOf(across(hinge, other));
            const leafWidth = w / 2;
            const knee = add(
                add(hinge, u, leafWidth * 0.5),
                s,
                leafWidth * 0.87,
            );
            const end = add(hinge, u, leafWidth);

            return [
                {
                    type: 'poly',
                    layer: 'A-DOOR',
                    points: [hinge, knee, end],
                    closed: false,
                },
            ];
        }
        case 'opening':
            return [];
        case 'roller': {
            // A shutter rolls up, it swings nowhere: its curtain down across
            // the opening on the side it is hung, and the box it rolls into
            const p = pointAlong(wall.plan, at - w / 2);
            const q = pointAlong(wall.plan, at + w / 2);

            return [
                panel(at - w / 2, at + w / 2, half),
                {
                    type: 'poly',
                    layer: 'A-DOOR',
                    points: [add(p, s, half + 25), add(q, s, half + 25)],
                    closed: false,
                },
            ];
        }
        default:
            return leaf(hinge, other, w);
    }
}

/** A window's marks: its wall's two faces across the opening, and the glass between. */
function windowMarks(wall: Wall, opening: Opening): Mark[] {
    const part = opening.plan;
    const n = leftOf(wall.plan);
    const at = clampAt(wall.plan, part.width, part.at);
    const p = pointAlong(wall.plan, at - part.width / 2);
    const q = pointAlong(wall.plan, at + part.width / 2);
    const half = wall.plan.thickness / 2;
    const line = (off: number): Mark => ({
        type: 'poly',
        layer: 'A-GLAZ',
        points: [add(p, n, off), add(q, n, off)],
        closed: false,
    });

    return [line(-half), line(0), line(half)];
}

/** A look's shape (fractions of the box) on the board, turned with its piece. */
function lookMarks(item: Furniture, look: Look, layer: Layer): Mark[] {
    const { width: w, height: h } = item;
    const on = (u: number, v: number) => turn(item, item.rotation, u, v);

    if ('l' in look) {
        const [x1, y1, x2, y2] = look.l;

        return [
            {
                type: 'poly',
                layer,
                points: [on(x1 * w, y1 * h), on(x2 * w, y2 * h)],
                closed: false,
            },
        ];
    }

    if ('o' in look) {
        const [x, y, ow, oh] = look.o;
        const [cx, cy, rx, ry] = [
            (x + ow / 2) * w,
            (y + oh / 2) * h,
            (ow / 2) * w,
            (oh / 2) * h,
        ];

        return [
            {
                type: 'poly',
                layer,
                points: Array.from({ length: 24 }, (_, k) =>
                    on(
                        cx + rx * Math.cos((k * Math.PI) / 12),
                        cy + ry * Math.sin((k * Math.PI) / 12),
                    ),
                ),
                closed: true,
            },
        ];
    }

    if ('a' in look) {
        const [cx, cy, r] = look.a;
        const radius = r * Math.min(w, h);
        const steps = 12;

        return [
            {
                type: 'poly',
                layer,
                points: Array.from({ length: steps + 1 }, (_, k) => {
                    const a =
                        ((look.from + ((look.to - look.from) * k) / steps) *
                            Math.PI) /
                        180;

                    return on(
                        cx * w + radius * Math.cos(a),
                        cy * h + radius * Math.sin(a),
                    );
                }),
                closed: false,
            },
        ];
    }

    const [x, y, rw, rh] = look.r;
    const [x0, y0, x1, y1] = [x * w, y * h, (x + rw) * w, (y + rh) * h];
    const r = Math.max(
        0,
        Math.min(look.round ?? 0, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2),
    );
    const points: Point[] = [];

    if (r < 0.5) {
        points.push(on(x0, y0), on(x1, y0), on(x1, y1), on(x0, y1));
    } else {
        // Each corner a quarter circle, in four steps
        const corners: [number, number, number][] = [
            [x1 - r, y0 + r, -90],
            [x1 - r, y1 - r, 0],
            [x0 + r, y1 - r, 90],
            [x0 + r, y0 + r, 180],
        ];

        for (const [cx, cy, from] of corners) {
            for (let k = 0; k <= 4; k++) {
                const a = ((from + 22.5 * k) * Math.PI) / 180;
                points.push(on(cx + r * Math.cos(a), cy + r * Math.sin(a)));
            }
        }
    }

    return [{ type: 'poly', layer, points, closed: true, fill: look.fill }];
}

function furnitureMarks(item: Furniture): Mark[] {
    const piece = pieceOf(item.plan.piece);
    const layer: Layer =
        piece?.ifc === 'IfcSanitaryTerminal' ||
        piece?.ifc === 'IfcElectricAppliance'
            ? 'A-FLOR-FIXT'
            : 'A-FURN';

    return lookOf(item.plan.piece, item.width, item.height).flatMap((look) =>
        lookMarks(item, look, layer),
    );
}

/** How many risers a stair has: as said, or as many as keep each under the steepest. */
export function risersOf(stair: Stair, storeys: Storey[]): number {
    const on = storeys.find((s) => s.id === stair.plan.storey);
    const to =
        storeys.find((s) => s.id === stair.plan.to) ??
        [...storeys]
            .sort((p, q) => p.elevation - q.elevation)
            .find((s) => on && s.elevation > on.elevation);
    const rise = on && to ? to.elevation - on.elevation : (on?.height ?? 280);

    return stair.plan.risers ?? Math.max(1, Math.ceil(rise / MAX_RISER));
}

function stairMarks(stair: Stair, storeys: Storey[], textSize: number): Mark[] {
    const { width: w, height: h } = stair;
    const on = (u: number, v: number) => turn(stair, stair.rotation, u, v);
    const risers = risersOf(stair, storeys);
    const marks: Mark[] = [
        {
            type: 'poly',
            layer: 'A-FLOR-STRS',
            points: cornersOf(stair),
            closed: true,
        },
    ];

    for (let i = 1; i < risers; i++) {
        const u = (w * i) / risers;
        marks.push({
            type: 'poly',
            layer: 'A-FLOR-STRS',
            points: [on(u, 0), on(u, h)],
            closed: false,
        });
    }

    // The walking line, from the bottom step up, with its arrow at the top
    const [from, to] = stair.plan.reverse
        ? [w - w / risers / 2, w / risers / 2]
        : [w / risers / 2, w - w / risers / 2];
    const head = Math.min(h / 4, textSize * 1.2);
    const back = Math.sign(from - to);
    marks.push(
        {
            type: 'poly',
            layer: 'A-FLOR-STRS',
            points: [on(from, h / 2), on(to, h / 2)],
            closed: false,
        },
        {
            type: 'poly',
            layer: 'A-FLOR-STRS',
            points: [
                on(to + back * head, h / 2 - head / 2),
                on(to, h / 2),
                on(to + back * head, h / 2 + head / 2),
            ],
            closed: false,
        },
        {
            type: 'text',
            layer: 'A-FLOR-STRS',
            at: on(from, h / 2 - Math.min(h / 4, textSize)),
            text: 'UP',
            size: textSize,
            align: 'center',
            angle: 0,
        },
    );

    return marks;
}

/** A room's area as plans write it: square metres to two places. */
export const areaWords = (squareUnits: number) =>
    `${(squareUnits / 10000).toFixed(2)} m²`;

/** A dimension's figure: millimetres, as metric drawings write them, without the unit. */
export const dimensionWords = (units: number) => String(Math.round(units * 10));

/** The house's dimension chains: overall and between the inside walls, above and to the left of it. */
function dimensionMarks(
    drawing: StoreyDrawing,
    paper: (mm: number) => number,
): Mark[] {
    const points = drawing.footprint.flat();

    if (!points.length) {
        return [];
    }

    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const [x0, x1, y0, y1] = [
        Math.min(...xs),
        Math.max(...xs),
        Math.min(...ys),
        Math.max(...ys),
    ];
    const thickest = Math.max(
        0,
        ...drawing.pieces.walls.map((w) => w.plan.thickness),
    );
    const marks: Mark[] = [];
    const size = paper(2.2);
    const tick = paper(1.2);
    const layer: Layer = 'A-ANNO-DIMS';
    // The walls' centre lines running across a side, inside the house
    const axes = (horizontal: boolean) => {
        const low = horizontal ? x0 : y0;
        const high = horizontal ? x1 : y1;
        const found = drawing.pieces.walls
            .filter((w) =>
                horizontal
                    ? Math.abs(w.plan.a.x - w.plan.b.x) < 1
                    : Math.abs(w.plan.a.y - w.plan.b.y) < 1,
            )
            .map((w) => (horizontal ? w.plan.a.x : w.plan.a.y))
            .filter((v) => v > low + thickest && v < high - thickest);

        return [
            low,
            ...[...new Set(found.map((v) => Math.round(v * 10) / 10))].sort(
                (p, q) => p - q,
            ),
            high,
        ];
    };
    const chain = (horizontal: boolean, stops: number[], offset: number) => {
        // Along the top (y = y0 - offset) or down the left (x = x0 - offset)
        const at = (v: number): Point =>
            horizontal ? { x: v, y: y0 - offset } : { x: x0 - offset, y: v };
        const edge = horizontal ? y0 : x0;
        marks.push({
            type: 'poly',
            layer,
            points: [at(stops[0]), at(stops[stops.length - 1])],
            closed: false,
        });

        for (const v of stops) {
            const p = at(v);
            // From just off the house to just past the line
            const near = horizontal
                ? { x: v, y: edge - paper(1.5) }
                : { x: edge - paper(1.5), y: v };
            const past = horizontal
                ? { x: v, y: p.y - paper(1.5) }
                : { x: p.x - paper(1.5), y: v };
            marks.push(
                { type: 'poly', layer, points: [near, past], closed: false },
                {
                    type: 'poly',
                    layer,
                    points: [
                        { x: p.x - tick, y: p.y + tick },
                        { x: p.x + tick, y: p.y - tick },
                    ],
                    closed: false,
                },
            );
        }

        for (let i = 0; i + 1 < stops.length; i++) {
            const middle = at((stops[i] + stops[i + 1]) / 2);
            const lift = paper(0.8) + size / 2;
            marks.push({
                type: 'text',
                layer,
                at: horizontal
                    ? { x: middle.x, y: middle.y - lift }
                    : { x: middle.x - lift, y: middle.y },
                text: dimensionWords(stops[i + 1] - stops[i]),
                size,
                align: 'center',
                angle: horizontal ? 0 : -90,
            });
        }
    };

    for (const horizontal of [true, false]) {
        const stops = axes(horizontal);

        if (stops.length > 2) {
            chain(horizontal, stops, paper(8));
            chain(horizontal, [stops[0], stops[stops.length - 1]], paper(15));
        } else {
            chain(horizontal, stops, paper(8));
        }
    }

    return marks;
}

/**
 * A storey's marks for a plan printed at 1:`scale`: everything but the walls'
 * own fill (`drawing.walls`), which the walls' outlines on A-WALL repeat.
 */
export function marksOf(
    drawing: StoreyDrawing,
    scale: number,
    dimensions = true,
): Mark[] {
    // A length on paper (mm) as board units at this scale
    const paper = (mm: number) => (mm * scale) / 10;
    const { pieces, settings } = drawing;
    const marks: Mark[] = drawing.walls.map((points) => ({
        type: 'poly',
        layer: 'A-WALL',
        points,
        closed: true,
    }));

    for (const opening of pieces.openings) {
        const wall = pieces.walls.find((w) => w.id === opening.plan.wall);

        if (wall) {
            marks.push(
                ...(opening.kind === 'door'
                    ? doorMarks(wall, opening)
                    : windowMarks(wall, opening)),
            );
        }
    }

    for (const stair of pieces.stairs) {
        marks.push(...stairMarks(stair, settings.storeys, paper(2.2)));
    }

    for (const piece of pieces.furniture) {
        marks.push(...furnitureMarks(piece));
    }

    for (const room of drawing.rooms) {
        marks.push({
            type: 'poly',
            layer: 'A-AREA',
            points: room.outline,
            closed: true,
        });
        const named = room.room ? middleOf(room.room) : null;
        const at = named && inside(named, room.outline) ? named : room.label;
        const size = paper(3);

        if (room.room?.text) {
            marks.push({
                type: 'text',
                layer: 'A-AREA-IDEN',
                at: { x: at.x, y: at.y - size * 0.7 },
                text: room.room.text,
                size,
                align: 'center',
                angle: 0,
                bold: true,
            });
        }

        marks.push({
            type: 'text',
            layer: 'A-AREA-IDEN',
            at: room.room?.text ? { x: at.x, y: at.y + size * 0.7 } : at,
            text: areaWords(room.area),
            size: paper(2.2),
            align: 'center',
            angle: 0,
        });
    }

    if (dimensions) {
        marks.push(...dimensionMarks(drawing, paper));
    }

    return marks;
}

export type Box = { x0: number; y0: number; x1: number; y1: number };

/** How far the marks reach, words by a rough measure of their width. */
export function boundsOf(marks: Mark[]): Box | null {
    const points = marks.flatMap((mark): Point[] => {
        switch (mark.type) {
            case 'poly':
                return mark.points;
            case 'arc': {
                // Points along the arc itself, not its whole circle
                const sweep = (((mark.end - mark.start) % 360) + 360) % 360;

                return Array.from({ length: 9 }, (_, k) => {
                    const a = ((mark.start + (sweep * k) / 8) * Math.PI) / 180;

                    return add(
                        mark.centre,
                        { x: Math.cos(a), y: Math.sin(a) },
                        mark.radius,
                    );
                });
            }
            default: {
                const half = (mark.text.length * mark.size * 0.6) / 2;
                const upright = Math.abs(mark.angle) === 90;
                const [hx, hy] = upright
                    ? [mark.size / 2, half]
                    : [half, mark.size / 2];

                return [
                    { x: mark.at.x - hx, y: mark.at.y - hy },
                    { x: mark.at.x + hx, y: mark.at.y + hy },
                ];
            }
        }
    });

    if (!points.length) {
        return null;
    }

    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);

    return {
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
    };
}
