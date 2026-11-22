// A storey's plan out as DXF for CAD (AutoCAD, BricsCAD, LibreCAD, DraftSight,
// QCAD), and any DXF read back in as lines to trace over.
//
// Out: the plan's marks (plan2d.ts) on the US National CAD Standard's layers
// -- A-WALL the walls cut through, A-DOOR, A-GLAZ, A-AREA and A-AREA-IDEN the
// rooms' outlines, names and areas, A-FURN and A-FLOR-FIXT, A-FLOR-STRS,
// A-ANNO-DIMS and a note on A-ANNO-NOTE -- in millimetres ($INSUNITS 4) with y
// up, the board's origin kept. As the laser's DXF (cad/export.ts) it is R12
// (AC1009), which every CAD program reads: polylines are POLYLINE / VERTEX,
// and words other than plain ASCII (Thai names) are written as \U+XXXX, which
// AutoCAD and LibreCAD read in every version.
//
// In: lines, polylines (curved segments too), arcs, circles, words and the
// blocks inserted, each on its layer, in board units by the file's $INSUNITS
// (millimetres when it doesn't say). Where walls are drawn as pairs of
// parallel lines on a wall layer, their centre lines are worked out too.
import type { PlanItem, PlanSettings, Point, WallPart } from '../model';
import { length } from '../model';
import { round, wallItem } from './common';
import type { Layer } from './plan2d';
import { DISCLAIMER, LAYERS, boundsOf, drawStorey, marksOf } from './plan2d';

/** Each layer's colour (AutoCAD's colour index): walls white, openings and rooms each their own. */
const COLOURS: Record<Layer, number> = {
    'A-WALL': 7,
    'A-DOOR': 3,
    'A-GLAZ': 4,
    'A-AREA': 9,
    'A-AREA-IDEN': 2,
    'A-FURN': 8,
    'A-FLOR-FIXT': 8,
    'A-FLOR-STRS': 6,
    'A-ANNO-DIMS': 1,
    'A-ANNO-NOTE': 7,
};

const n = (value: number) => {
    const r = Math.round(value * 1000) / 1000;

    return String(Object.is(r, -0) ? 0 : r);
};

/** Words for a DXF: anything but plain ASCII as \U+XXXX. */
export function dxfText(text: string): string {
    return Array.from(text.replace(/[\r\n]+/g, ' '))
        .map((char) => {
            const code = char.codePointAt(0)!;

            return code >= 0x20 && code <= 0x7e
                ? char
                : `\\U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
        })
        .join('');
}

export type DxfOptions = { title?: string; scale?: number };

/**
 * One storey's plan as a DXF, in millimetres, its words sized for printing
 * at 1:`scale` (1:100 unless said).
 */
export async function exportDxf(
    items: PlanItem[],
    settings: Partial<PlanSettings>,
    storeyId?: string,
    options: DxfOptions = {},
): Promise<string> {
    const scale = options.scale ?? 100;
    const drawing = await drawStorey(items, settings, storeyId);
    const marks = marksOf(drawing, scale);
    const bounds = boundsOf(marks) ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
    const paper = (mm: number) => (mm * scale) / 10;
    // The note under the plan: what it is, and that it is for planning only
    const note = [
        `${options.title ? `${options.title}, ` : ''}${drawing.storey.name}. Scale 1:${scale}. Millimetres.`,
        DISCLAIMER,
    ];
    note.forEach((text, i) =>
        marks.push({
            type: 'text',
            layer: 'A-ANNO-NOTE',
            at: { x: bounds.x0, y: bounds.y1 + paper(8 + i * 5) },
            text,
            size: paper(2.5),
            align: 'left',
            angle: 0,
        }),
    );
    const all = boundsOf(marks)!;
    // Board units (cm, y down) as the file's millimetres, y up
    const X = (p: Point) => n(p.x * 10);
    const Y = (p: Point) => n(-p.y * 10);
    const out: string[] = [
        '999',
        `Zyrenn floor plan: ${dxfText(options.title ?? '')} ${dxfText(drawing.storey.name)}`,
        '0',
        'SECTION',
        '2',
        'HEADER',
        '9',
        '$ACADVER',
        '1',
        'AC1009',
        '9',
        '$INSUNITS',
        '70',
        '4',
        '9',
        '$MEASUREMENT',
        '70',
        '1',
        '9',
        '$EXTMIN',
        '10',
        X({ x: all.x0, y: 0 }),
        '20',
        Y({ x: 0, y: all.y1 }),
        '9',
        '$EXTMAX',
        '10',
        X({ x: all.x1, y: 0 }),
        '20',
        Y({ x: 0, y: all.y0 }),
        '0',
        'ENDSEC',
        '0',
        'SECTION',
        '2',
        'TABLES',
        '0',
        'TABLE',
        '2',
        'LTYPE',
        '70',
        '1',
        '0',
        'LTYPE',
        '2',
        'CONTINUOUS',
        '70',
        '0',
        '3',
        'Solid line',
        '72',
        '65',
        '73',
        '0',
        '40',
        '0',
        '0',
        'ENDTAB',
        '0',
        'TABLE',
        '2',
        'LAYER',
        '70',
        String(Object.keys(LAYERS).length),
    ];

    for (const layer of Object.keys(LAYERS) as Layer[]) {
        out.push(
            '0',
            'LAYER',
            '2',
            layer,
            '70',
            '0',
            '62',
            String(COLOURS[layer]),
            '6',
            'CONTINUOUS',
        );
    }

    out.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');

    for (const mark of marks) {
        const layer = mark.layer;

        if (mark.type === 'poly') {
            out.push(
                '0',
                'POLYLINE',
                '8',
                layer,
                '66',
                '1',
                '70',
                mark.closed ? '1' : '0',
                '10',
                '0',
                '20',
                '0',
                '30',
                '0',
            );

            for (const p of mark.points) {
                out.push(
                    '0',
                    'VERTEX',
                    '8',
                    layer,
                    '10',
                    X(p),
                    '20',
                    Y(p),
                    '30',
                    '0',
                );
            }

            out.push('0', 'SEQEND', '8', layer);
        } else if (mark.type === 'arc') {
            // The board's angles run clockwise on screen; DXF's anticlockwise with y up
            out.push(
                '0',
                'ARC',
                '8',
                layer,
                '10',
                X(mark.centre),
                '20',
                Y(mark.centre),
                '30',
                '0',
                '40',
                n(mark.radius * 10),
                '50',
                n(((-mark.end % 360) + 360) % 360),
                '51',
                n(((-mark.start % 360) + 360) % 360),
            );
        } else {
            const justify =
                mark.align === 'center'
                    ? '1'
                    : mark.align === 'right'
                      ? '2'
                      : '0';
            out.push(
                '0',
                'TEXT',
                '8',
                layer,
                '10',
                X(mark.at),
                '20',
                Y(mark.at),
                '30',
                '0',
                '40',
                n(mark.size * 10),
                '1',
                dxfText(mark.text),
                '50',
                n(-mark.angle),
                '72',
                justify,
                '11',
                X(mark.at),
                '21',
                Y(mark.at),
                '31',
                '0',
                '73',
                '2',
            );
        }
    }

    out.push('0', 'ENDSEC', '0', 'EOF');

    return `${out.join('\n')}\n`;
}

// ------------------------------------------------------------------ Reading

/** Millimetres in one of each $INSUNITS. */
const UNITS: Record<number, [number, string]> = {
    1: [25.4, 'inches'],
    2: [304.8, 'feet'],
    4: [1, 'millimetres'],
    5: [10, 'centimetres'],
    6: [1000, 'metres'],
    14: [100, 'decimetres'],
};

/** One thing to trace over, on the board (centimetres, y down). */
export type UnderlayShape =
    | {
          kind: 'line' | 'polyline' | 'arc' | 'circle';
          layer: string;
          points: Point[];
          closed: boolean;
      }
    | {
          kind: 'text';
          layer: string;
          at: Point;
          text: string;
          size: number;
          angle: number;
      };

export type DxfUnderlay = {
    /** What the file's units were, as it said them (or millimetres, when it didn't). */
    units: string;
    layers: string[];
    shapes: UnderlayShape[];
    /** Walls found where the file draws them as pairs of parallel lines on a wall layer. */
    walls: PlanItem<WallPart>[];
};

type Pair = [number, string];
type Raw = { type: string; fields: Pair[]; vertices: Pair[][] };

const pairsOf = (text: string): Pair[] => {
    const lines = text.split(/\r?\n/);
    const pairs: Pair[] = [];

    for (let at = 0; at + 1 < lines.length; at += 2) {
        pairs.push([
            Number(lines[at].trim()),
            lines[at + 1].replace(/\s+$/, '').replace(/^\s+/, ''),
        ]);
    }

    return pairs;
};

/** A section's entities, a polyline's vertices kept with it. */
function entitiesOf(pairs: Pair[], from: number, to: number): Raw[] {
    const out: Raw[] = [];
    let at = from;

    while (at < to) {
        const [, type] = pairs[at];
        const fields: Pair[] = [];
        at++;

        while (at < to && pairs[at][0] !== 0) {
            fields.push(pairs[at]);
            at++;
        }

        if (
            type === 'VERTEX' &&
            out.length &&
            out[out.length - 1].type === 'POLYLINE'
        ) {
            out[out.length - 1].vertices.push(fields);
        } else if (type !== 'SEQEND') {
            out.push({ type, fields, vertices: [] });
        }
    }

    return out;
}

/** Words as CAD keeps them, made plain: \U+XXXX, %%d and the like, MTEXT's formatting. */
export function plainDxfText(text: string): string {
    return text
        .replace(/\\U\+([0-9A-Fa-f]{4,5})/g, (_, hex) =>
            String.fromCodePoint(parseInt(hex, 16)),
        )
        .replace(/\\P/g, '\n')
        .replace(/\\[ACcFfHQTW][^;]*;/g, '')
        .replace(/\\[LlOoKk]/g, '')
        .replace(/[{}]/g, '')
        .replace(/%%[dD]/g, '°')
        .replace(/%%[pP]/g, '±')
        .replace(/%%[cC]/g, 'Ø')
        .replace(/\\\\/g, '\\');
}

type Transform = {
    at: [number, number];
    base: [number, number];
    sx: number;
    sy: number;
    angle: number;
};

const place = (
    stack: Transform[],
    [x, y]: [number, number],
): [number, number] => {
    for (let i = stack.length - 1; i >= 0; i--) {
        const t = stack[i];
        const u = (x - t.base[0]) * t.sx;
        const v = (y - t.base[1]) * t.sy;
        const a = (t.angle * Math.PI) / 180;
        [x, y] = [
            t.at[0] + u * Math.cos(a) - v * Math.sin(a),
            t.at[1] + u * Math.sin(a) + v * Math.cos(a),
        ];
    }

    return [x, y];
};

/** Points round an arc, anticlockwise from `from` to `to` degrees (DXF's way). */
const arcPoints = (
    cx: number,
    cy: number,
    r: number,
    from: number,
    to: number,
): [number, number][] => {
    const sweep = ((to - from + 360) % 360 || 360) * (Math.PI / 180);
    const steps = Math.max(2, Math.ceil((48 * sweep) / (2 * Math.PI)));
    const start = (from * Math.PI) / 180;

    return Array.from({ length: steps + 1 }, (_, i) => {
        const a = start + (sweep * i) / steps;

        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    });
};

/** A polyline's points, each curved segment (its bulge) as an arc. */
function withBulges(
    points: [number, number, number][],
    closed: boolean,
): [number, number][] {
    const out: [number, number][] = [];
    const count = closed ? points.length : points.length - 1;

    for (let i = 0; i < count; i++) {
        const [x1, y1, bulge] = points[i];
        const [x2, y2] = points[(i + 1) % points.length];
        out.push([x1, y1]);

        if (Math.abs(bulge) > 1e-9) {
            const angle = 4 * Math.atan(bulge);
            const chord = Math.hypot(x2 - x1, y2 - y1);
            const r = chord / (2 * Math.sin(Math.abs(angle) / 2));
            const off =
                Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2)) *
                Math.sign(bulge) *
                (Math.abs(angle) > Math.PI ? -1 : 1);
            const [cx, cy] = [
                (x1 + x2) / 2 - ((y2 - y1) / chord) * off,
                (y1 + y2) / 2 + ((x2 - x1) / chord) * off,
            ];
            const a1 = Math.atan2(y1 - cy, x1 - cx);
            const steps = Math.max(
                2,
                Math.ceil((24 * Math.abs(angle)) / Math.PI),
            );

            for (let s = 1; s < steps; s++) {
                const a = a1 + (angle * s) / steps;
                out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
            }
        }
    }

    if (!closed && points.length) {
        out.push([points[points.length - 1][0], points[points.length - 1][1]]);
    }

    return out;
}

/**
 * A DXF's drawing as shapes to trace over, in board units with y down,
 * blocks inserted where the file puts them; and, where its walls are drawn
 * as pairs of parallel lines on a layer named for walls, those walls' centre
 * lines as walls on `storey`.
 */
export function importDxf(text: string, storey = 'ground'): DxfUnderlay {
    const pairs = pairsOf(text);

    if (!pairs.some(([code, value]) => code === 0 && value === 'SECTION')) {
        throw new Error('That isn’t a DXF file.');
    }

    const unitsAt = pairs.findIndex(
        ([code, value]) => code === 9 && value === '$INSUNITS',
    );
    const [mm, units] = UNITS[
        unitsAt >= 0 ? Number(pairs[unitsAt + 1]?.[1]) : 4
    ] ?? [1, 'millimetres'];
    const toBoard = ([x, y]: [number, number]): Point => ({
        x: round((x * mm) / 10),
        y: round((-y * mm) / 10),
    });
    const section = (name: string) => {
        const start = pairs.findIndex(
            ([code, value], at) =>
                code === 2 &&
                value === name &&
                pairs[at - 1]?.[1] === 'SECTION',
        );
        const end =
            start < 0
                ? -1
                : pairs.findIndex(
                      ([code, value], at) =>
                          at > start && code === 0 && value === 'ENDSEC',
                  );

        return start < 0
            ? null
            : ([start + 1, end < 0 ? pairs.length : end] as [number, number]);
    };

    // The blocks, by name, each with its base point
    const blocks = new Map<
        string,
        { base: [number, number]; entities: Raw[] }
    >();
    const blockSection = section('BLOCKS');

    if (blockSection) {
        let current: {
            name: string;
            base: [number, number];
            entities: Raw[];
        } | null = null;

        for (const raw of entitiesOf(pairs, ...blockSection)) {
            const one = (code: number) =>
                raw.fields.find(([c]) => c === code)?.[1];

            if (raw.type === 'BLOCK') {
                current = {
                    name: one(2) ?? '',
                    base: [Number(one(10) ?? 0), Number(one(20) ?? 0)],
                    entities: [],
                };
            } else if (raw.type === 'ENDBLK') {
                if (current) {
                    blocks.set(current.name, current);
                }

                current = null;
            } else {
                current?.entities.push(raw);
            }
        }
    }

    const shapes: UnderlayShape[] = [];
    const draw = (
        raws: Raw[],
        stack: Transform[],
        inherited: string | null,
        depth: number,
    ) => {
        for (const raw of raws) {
            const one = (code: number) =>
                raw.fields.find(([c]) => c === code)?.[1];
            const num = (code: number, fallback = 0) => {
                const v = one(code);

                return v === undefined ? fallback : Number(v);
            };
            const own = one(8) ?? '0';
            const layer = own === '0' && inherited ? inherited : own;
            const placed = (points: [number, number][]) =>
                points.map((p) => toBoard(place(stack, p)));

            switch (raw.type) {
                case 'LINE':
                    shapes.push({
                        kind: 'line',
                        layer,
                        points: placed([
                            [num(10), num(20)],
                            [num(11), num(21)],
                        ]),
                        closed: false,
                    });
                    break;
                case 'CIRCLE':
                    shapes.push({
                        kind: 'circle',
                        layer,
                        points: placed(
                            arcPoints(num(10), num(20), num(40), 0, 360).slice(
                                0,
                                -1,
                            ),
                        ),
                        closed: true,
                    });
                    break;
                case 'ARC':
                    shapes.push({
                        kind: 'arc',
                        layer,
                        points: placed(
                            arcPoints(
                                num(10),
                                num(20),
                                num(40),
                                num(50),
                                num(51),
                            ),
                        ),
                        closed: false,
                    });
                    break;
                case 'LWPOLYLINE': {
                    const points: [number, number, number][] = [];

                    for (const [code, value] of raw.fields) {
                        if (code === 10) {
                            points.push([Number(value), 0, 0]);
                        } else if (code === 20 && points.length) {
                            points[points.length - 1][1] = Number(value);
                        } else if (code === 42 && points.length) {
                            points[points.length - 1][2] = Number(value);
                        }
                    }

                    const closed = (num(70) & 1) === 1;
                    shapes.push({
                        kind: 'polyline',
                        layer,
                        points: placed(withBulges(points, closed)),
                        closed,
                    });
                    break;
                }
                case 'POLYLINE': {
                    const points = raw.vertices.map(
                        (fields): [number, number, number] => {
                            const get = (code: number) =>
                                Number(
                                    fields.find(([c]) => c === code)?.[1] ?? 0,
                                );

                            return [get(10), get(20), get(42)];
                        },
                    );
                    const closed = (num(70) & 1) === 1;

                    if (points.length >= 2) {
                        shapes.push({
                            kind: 'polyline',
                            layer,
                            points: placed(withBulges(points, closed)),
                            closed,
                        });
                    }

                    break;
                }
                case 'TEXT':
                case 'MTEXT': {
                    const justified =
                        raw.type === 'TEXT' &&
                        (num(72) !== 0 || num(73) !== 0) &&
                        one(11) !== undefined;
                    const words =
                        raw.type === 'MTEXT'
                            ? raw.fields
                                  .filter(([c]) => c === 3 || c === 1)
                                  .map(([, v]) => v)
                                  .join('')
                            : (one(1) ?? '');
                    const at = place(
                        stack,
                        justified ? [num(11), num(21)] : [num(10), num(20)],
                    );
                    const scaleBy = stack.reduce(
                        (k, t) => k * Math.abs(t.sy),
                        1,
                    );
                    shapes.push({
                        kind: 'text',
                        layer,
                        at: toBoard(at),
                        text: plainDxfText(words),
                        size: round((num(40) * scaleBy * mm) / 10),
                        angle: round(
                            -(
                                num(50) +
                                stack.reduce((sum, t) => sum + t.angle, 0)
                            ),
                            3,
                        ),
                    });
                    break;
                }
                case 'INSERT': {
                    const block = blocks.get(one(2) ?? '');

                    if (block && depth < 8) {
                        draw(
                            block.entities,
                            [
                                ...stack,
                                {
                                    at: [num(10), num(20)],
                                    base: block.base,
                                    sx: num(41, 1),
                                    sy: num(42, 1),
                                    angle: num(50),
                                },
                            ],
                            layer,
                            depth + 1,
                        );
                    }

                    break;
                }
            }
        }
    };

    const entities = section('ENTITIES');

    if (entities) {
        draw(entitiesOf(pairs, ...entities), [], null, 0);
    }

    return {
        units,
        layers: [...new Set(shapes.map((shape) => shape.layer))].sort(),
        shapes,
        walls: wallsFrom(shapes, storey),
    };
}

// ---------------------------------------------------- Walls from line pairs

/** How thick a wall drawn as two lines may be, board units. */
const THINNEST = 5;
const THICKEST = 60;
/** The shortest run of a wall's face that counts, board units. */
const SHORTEST = 25;
/** The widest gap (a doorway) a wall's centre line is carried across. */
const WIDEST_GAP = 250;

type Segment = { a: Point; b: Point };

/**
 * Walls from a drawing's wall layers, where each wall is its two faces:
 * each straight run paired with the nearest run parallel to it a wall's
 * thickness away, the middle between them its centre line, runs of one line
 * joined across doorways, and ends carried to the centre line they meet.
 */
export function wallsFrom(
    shapes: UnderlayShape[],
    storey: string,
): PlanItem<WallPart>[] {
    const runs: Segment[] = [];

    for (const shape of shapes) {
        if (
            shape.kind === 'text' ||
            !/WALL/i.test(shape.layer) ||
            /PATT|HATCH|NPLT/i.test(shape.layer)
        ) {
            continue;
        }

        const points = shape.closed
            ? [...shape.points, shape.points[0]]
            : shape.points;

        for (let i = 0; i + 1 < points.length; i++) {
            if (length(points[i], points[i + 1]) >= SHORTEST) {
                runs.push({ a: points[i], b: points[i + 1] });
            }
        }
    }

    // Each run's nearest parallel partner, and the middle line over where they overlap
    type Found = { a: Point; b: Point; thickness: number };
    const centres: Found[] = [];
    const nearest = runs.map((run, i) => {
        const l = length(run.a, run.b);
        const d = { x: (run.b.x - run.a.x) / l, y: (run.b.y - run.a.y) / l };
        let best: { j: number; off: number; from: number; to: number } | null =
            null;

        runs.forEach((other, j) => {
            if (j === i) {
                return;
            }

            const ol = length(other.a, other.b);
            const e = {
                x: (other.b.x - other.a.x) / ol,
                y: (other.b.y - other.a.y) / ol,
            };

            if (Math.abs(d.x * e.y - d.y * e.x) > 0.01) {
                return;
            }

            const off =
                (other.a.x - run.a.x) * -d.y + (other.a.y - run.a.y) * d.x;
            const ends = [other.a, other.b].map(
                (p) => (p.x - run.a.x) * d.x + (p.y - run.a.y) * d.y,
            );
            const from = Math.max(0, Math.min(...ends));
            const to = Math.min(l, Math.max(...ends));

            if (
                Math.abs(off) < THINNEST ||
                Math.abs(off) > THICKEST ||
                to - from < SHORTEST
            ) {
                return;
            }

            if (!best || Math.abs(off) < Math.abs(best.off)) {
                best = { j, off, from, to };
            }
        });

        return {
            run,
            d,
            best: best as {
                j: number;
                off: number;
                from: number;
                to: number;
            } | null,
        };
    });

    const done = new Set<string>();

    for (const [i, { run, d, best }] of nearest.entries()) {
        if (!best || done.has(`${best.j}:${i}`)) {
            continue;
        }

        done.add(`${i}:${best.j}`);
        const n = { x: -d.y, y: d.x };
        const at = (t: number) => ({
            x: run.a.x + d.x * t + n.x * (best.off / 2),
            y: run.a.y + d.y * t + n.y * (best.off / 2),
        });
        centres.push({
            a: at(best.from),
            b: at(best.to),
            thickness: round(Math.abs(best.off)),
        });
    }

    // Runs of one line, joined: across a doorway, or where a T broke a face
    const joined: Found[] = centres.map((centre) => ({ ...centre }));
    const joinable = (one: Found, other: Found) => {
        const l = length(one.a, one.b);
        const d = { x: (one.b.x - one.a.x) / l, y: (one.b.y - one.a.y) / l };
        const ol = length(other.a, other.b);
        const e = {
            x: (other.b.x - other.a.x) / ol,
            y: (other.b.y - other.a.y) / ol,
        };
        const off = (other.a.x - one.a.x) * -d.y + (other.a.y - one.a.y) * d.x;

        if (
            Math.abs(other.thickness - one.thickness) > 1 ||
            Math.abs(d.x * e.y - d.y * e.x) > 0.01 ||
            Math.abs(off) > 1
        ) {
            return null;
        }

        const ends = [one.a, one.b, other.a, other.b].map((p) => ({
            p,
            t: (p.x - one.a.x) * d.x + (p.y - one.a.y) * d.y,
        }));
        const [, , c, e2] = ends;

        if (
            Math.min(c.t, e2.t) > l + WIDEST_GAP ||
            Math.max(c.t, e2.t) < -WIDEST_GAP
        ) {
            return null;
        }

        ends.sort((p, q) => p.t - q.t);

        return { a: ends[0].p, b: ends[ends.length - 1].p };
    };

    for (let again = true; again;) {
        again = false;

        for (let i = 0; i < joined.length && !again; i++) {
            for (let j = i + 1; j < joined.length && !again; j++) {
                const both = joinable(joined[i], joined[j]);

                if (both) {
                    Object.assign(joined[i], both);
                    joined.splice(j, 1);
                    again = true;
                }
            }
        }
    }

    // Ends carried to the centre line they come to: a corner, or a T
    for (const wall of joined) {
        for (const end of ['a', 'b'] as const) {
            const p = wall[end];
            const q = end === 'a' ? wall.b : wall.a;
            const d = { x: p.x - q.x, y: p.y - q.y };
            let best: { at: Point; by: number } | null = null;

            for (const other of joined) {
                if (other === wall) {
                    continue;
                }

                const e = {
                    x: other.b.x - other.a.x,
                    y: other.b.y - other.a.y,
                };
                const det = d.x * e.y - d.y * e.x;

                if (
                    Math.abs(det) <
                    1e-6 * length(p, q) * length(other.a, other.b)
                ) {
                    continue;
                }

                const t =
                    ((other.a.x - q.x) * e.y - (other.a.y - q.y) * e.x) / det;
                const s =
                    ((other.a.x - q.x) * d.y - (other.a.y - q.y) * d.x) / det;
                const at = { x: q.x + d.x * t, y: q.y + d.y * t };
                const by = length(at, p);
                const reach = other.thickness / 2 + wall.thickness / 2 + 2;
                const ol = length(other.a, other.b);

                if (
                    by <= reach &&
                    s * ol >= -reach &&
                    s * ol <= ol + reach &&
                    (!best || by < best.by)
                ) {
                    best = { at, by };
                }
            }

            if (best) {
                wall[end] = { x: round(best.at.x), y: round(best.at.y) };
            }
        }
    }

    return joined
        .filter((wall) => length(wall.a, wall.b) >= SHORTEST)
        .map((wall, i) =>
            wallItem(`dxf${i + 1}`, {
                storey,
                a: { x: round(wall.a.x), y: round(wall.a.y) },
                b: { x: round(wall.b.x), y: round(wall.b.y) },
                thickness: wall.thickness,
            }),
        );
}
