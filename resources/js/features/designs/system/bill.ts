// A design's bill of materials (#151): what to buy -- each library part by
// its size, "8 × M3 × 10 socket head cap screw" -- and what to make, each
// printed or cut part with its size. Copies count: a repeat makes n, a
// mirror doubles, and a design used whole brings its own parts along as
// many times as it is placed (a part of the system, an Uno, is bought
// whole, never opened).
import type { Built, Components } from '../engine/build';
import type { Part } from '../lang/evaluate';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { LIBRARY } from './library';

export type Bought = {
    ref: string;
    title: string;
    /** "M3 × 10" as the library offers it, or its sizes as said; "" for none. */
    size: string;
    group: string;
    count: number;
};

export type Made = {
    name: string;
    count: number;
    /** Its box, mm, largest first. */
    size: [number, number, number];
    /** One of it, cm³. */
    cm3: number;
};

export type Bill = { buy: Bought[]; make: Made[] };

/** How many of a part its line makes: its repeats times two for each mirror. */
export const copiesOf = (part: Part) =>
    part.repeat.reduce((all, each) => all * Math.max(1, each.count), 1) *
    2 ** part.mirror.length;

/** "M3 × 10" when the library offers this size by name, else its sizes said. */
function sizeLabel(ref: string, sized: Record<string, number> | undefined) {
    if (!sized || !Object.keys(sized).length) {
        return '';
    }

    const part = LIBRARY.find((each) => each.ref === ref);
    const offered = part?.sizes.find(
        (size) =>
            Object.entries(size.with).every(
                ([key, value]) => sized[key] === value,
            ) && Object.keys(size.with).length === Object.keys(sized).length,
    );

    return (
        offered?.label ??
        Object.entries(sized)
            .map(([key, value]) => `${key} ${Math.round(value * 100) / 100}`)
            .join(', ')
    );
}

/** A mesh's volume in its own units cubed, by its triangles. */
function volumeOf(mesh: { positions: Float32Array; index: Uint32Array }) {
    const p = mesh.positions;
    let sum = 0;

    for (let t = 0; t < mesh.index.length; t += 3) {
        const [a, b, c] = [
            mesh.index[t] * 3,
            mesh.index[t + 1] * 3,
            mesh.index[t + 2] * 3,
        ];
        sum +=
            p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
            p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
            p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
    }

    return Math.abs(sum) / 6;
}

/**
 * The bill of a design's parts as worked out. `built` gives each made
 * part's size and volume (one copy's); `components` the designs it uses
 * whole, opened for their own parts.
 */
export function billOf(
    parts: Part[],
    components: Components = {},
    built: Built | null = null,
    mmPerUnit = 1,
): Bill {
    const buy = new Map<string, Bought>();
    const make = new Map<string, Made>();

    const walk = (
        list: Part[],
        times: number,
        within: string[],
        top: boolean,
    ) => {
        for (const part of list) {
            if (part.hole) {
                continue;
            }

            const count = copiesOf(part) * times;
            const shape = part.shape;

            if (shape.kind === 'component') {
                const system = shape.ref.startsWith('system:');
                const design = components[shape.ref];

                // A design of one's own, used whole: its parts, as many times
                if (!system && design && !within.includes(shape.ref)) {
                    const read = parseDesign(design.source);
                    walk(
                        evaluateDesign(read, shape.sized ?? {}).parts,
                        count,
                        [...within, shape.ref],
                        false,
                    );
                    continue;
                }

                const size = sizeLabel(shape.ref, shape.sized);
                const key = `${shape.ref}|${size}`;
                const library = LIBRARY.find((each) => each.ref === shape.ref);
                const was = buy.get(key);

                buy.set(key, {
                    ref: shape.ref,
                    title: library?.title ?? design?.title ?? shape.ref,
                    size,
                    group: library?.group ?? 'Designs',
                    count: (was?.count ?? 0) + count,
                });
                continue;
            }

            // Something see-through to fit round is not made
            if (part.ghost) {
                continue;
            }

            const mesh = top ? built?.parts[part.name] : undefined;
            let size: [number, number, number] = [0, 0, 0];
            let cm3 = 0;

            if (mesh) {
                const p = mesh.positions;
                const min = [Infinity, Infinity, Infinity];
                const max = [-Infinity, -Infinity, -Infinity];

                for (let i = 0; i < p.length; i++) {
                    min[i % 3] = Math.min(min[i % 3], p[i]);
                    max[i % 3] = Math.max(max[i % 3], p[i]);
                }

                // The mesh holds every copy: one copy's volume is its share
                const copies = copiesOf(part);
                size = max
                    .map((high, i) => (high - min[i]) * mmPerUnit)
                    .sort((a, b) => b - a) as [number, number, number];
                cm3 = (volumeOf(mesh) * mmPerUnit ** 3) / 1000 / copies;

                if (copies > 1) {
                    // A box round all copies says nothing of one: leave it out
                    size = [0, 0, 0];
                }
            }

            const name = within.length
                ? `${part.name} (in ${components[within.at(-1)!]?.title ?? within.at(-1)})`
                : part.name;
            const was = make.get(name);
            make.set(name, {
                name,
                count: (was?.count ?? 0) + count,
                size,
                cm3,
            });
        }
    };

    walk(parts, 1, [], true);

    const order = (group: string) => {
        const at = [
            'Motors and servos',
            'Wheels and casters',
            'Electronics',
        ].indexOf(group);

        return at < 0 ? 9 : at;
    };

    return {
        buy: [...buy.values()].sort(
            (a, b) =>
                order(a.group) - order(b.group) ||
                a.title.localeCompare(b.title) ||
                a.size.localeCompare(b.size, undefined, { numeric: true }),
        ),
        make: [...make.values()],
    };
}

/** A bill's rows for a table: part, size, kind, count. */
export const billRows = (bill: Bill) => [
    ...bill.buy.map((each) => ({
        part: each.title,
        size: each.size,
        kind: 'Buy',
        count: each.count,
    })),
    ...bill.make.map((each) => ({
        part: each.name,
        size: each.size[0]
            ? each.size.map((n) => Math.round(n * 10) / 10).join(' × ') + ' mm'
            : '',
        kind: 'Make',
        count: each.count,
    })),
];
