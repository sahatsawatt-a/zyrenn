// Any DXF read in as an underlay to trace over (#140): lines, polylines
// (curved segments too), arcs, circles, words and the blocks inserted, each
// on its layer, in board units by the file's $INSUNITS (millimetres when it
// doesn't say); and the walls found where they are drawn as pairs of
// parallel lines on a wall layer (dxfWalls.ts).
import type { DxfPair } from '@/lib/dxfRead';
import { arcPoints, dxfPairs, withBulges } from '@/lib/dxfRead';
import type { PlanItem, Point, WallPart } from '../model';
import { round } from './common';
import { wallsFrom } from './dxfWalls';

/** Steps for a whole turn of a circle or a curved segment. */
const ROUND = 48;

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

type Raw = { type: string; fields: DxfPair[]; vertices: DxfPair[][] };

/** A section's entities, a polyline's vertices kept with it. */
function entitiesOf(pairs: DxfPair[], from: number, to: number): Raw[] {
    const out: Raw[] = [];
    let at = from;

    while (at < to) {
        const [, type] = pairs[at];
        const fields: DxfPair[] = [];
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

/**
 * A DXF's drawing as shapes to trace over, in board units with y down,
 * blocks inserted where the file puts them; and, where its walls are drawn
 * as pairs of parallel lines on a layer named for walls, those walls' centre
 * lines as walls on `storey`.
 */
export function importDxf(text: string, storey = 'ground'): DxfUnderlay {
    const pairs = dxfPairs(text);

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
                            arcPoints(
                                num(10),
                                num(20),
                                num(40),
                                0,
                                360,
                                ROUND,
                            ).slice(0, -1),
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
                                ROUND,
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
                        points: placed(withBulges(points, closed, ROUND)),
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
                            points: placed(withBulges(points, closed, ROUND)),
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
