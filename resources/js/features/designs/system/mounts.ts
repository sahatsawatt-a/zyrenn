// Where parts fasten (#152): a library part's mounting points -- an Uno's
// holes, a servo's tabs, a standoff's threaded top -- from its record, put
// where the part is in the design (turned, repeated, mirrored), so a part
// can be snapped onto another's, or fastened at them in one go: standoffs
// under a board, screws into them, a screw and nut through a bracket.
import { Euler, Quaternion, Vector3 } from 'three';
import { compile } from '@/features/notes/plot/expression';
import type { Part } from '../lang/evaluate';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { changePart, freeName, written } from '../lang/edit';
import { SYSTEM_DESIGNS } from './index';
import { LIBRARY } from './library';

type Vec3 = [number, number, number];

/**
 * hole (through), thread (female: a nut's face, a standoff's end), stud
 * (male: a screw's tip), seat (under a head), head, shaft, bore, spline,
 * slot, pins (a header row), pulley (a belt's centre) -- part.json's own words.
 */
export type MountKind =
    | 'hole'
    | 'thread'
    | 'stud'
    | 'seat'
    | 'head'
    | 'shaft'
    | 'bore'
    | 'spline'
    | 'slot'
    | 'pins'
    | 'pulley';

/** A mounting point in a part's own place: `facing` points out of the face it is on. */
export type Mount = {
    name: string;
    at: Vec3;
    facing: Vec3;
    /** The hole's (or shaft's) diameter, mm; for a thread or stud its metric size. */
    d: number;
    kind: MountKind;
};

/**
 * A mount as its record writes it: a sized part's points and sizes may be
 * formulas of its own sizes -- a standoff's top at [0, 0, "length"].
 */
export type MountRecord = Omit<Mount, 'at' | 'd'> & {
    at: (number | string)[];
    d: number | string;
};

/** A mount where its part is now in the design. */
export type Placed = Mount & {
    part: string;
    copy: number;
    world: Vec3;
    way: Vec3;
};

/**
 * A library part's mounts as placed: its formulas worked out with its own
 * sizes, as set where it is used ("with d = 4"); none for a part with no
 * record of them.
 */
export function mountsOf(
    ref: string | null | undefined,
    sized: Record<string, number> = {},
): Mount[] {
    const records =
        (ref && LIBRARY.find((each) => each.ref === ref)?.mounts) || [];

    if (!records.length) {
        return [];
    }

    const needs = records.some(
        (m) =>
            typeof m.d === 'string' || m.at.some((n) => typeof n === 'string'),
    );
    const scope: Record<string, number> = {};

    if (needs && ref && SYSTEM_DESIGNS[ref]) {
        const worked = evaluateDesign(
            parseDesign(SYSTEM_DESIGNS[ref].source),
            sized,
        );
        worked.sizes.forEach((size) => (scope[size.name] = size.value));
    }

    const value = (n: number | string) => {
        if (typeof n === 'number') {
            return n;
        }

        try {
            const worked = compile(n).value(scope);

            return Number.isFinite(worked) ? worked : 0;
        } catch {
            return 0;
        }
    };

    return records.map((m) => ({
        ...m,
        at: m.at.map(value) as Vec3,
        d: value(m.d),
    }));
}

/**
 * How a part is turned, as the build turns it: about x, then y, then z
 * (Manifold's rotate), which three.js calls the order ZYX.
 */
const turnOf = (turn: Vec3) =>
    new Quaternion().setFromEuler(
        new Euler(...(turn.map((n) => (n * Math.PI) / 180) as Vec3), 'ZYX'),
    );

/** A part's mounts, each copy's, where they are in the design. */
export function placedMounts(
    part: Part,
    mounts = part.shape.kind === 'component'
        ? mountsOf(part.shape.ref, part.shape.sized)
        : [],
): Placed[] {
    if (!mounts.length) {
        return [];
    }

    const turn = turnOf(part.turn);
    // The copies' offsets: repeats centred on where it is, then mirrors
    let offsets: Vec3[] = [[0, 0, 0]];

    for (const { count, every, along } of part.repeat) {
        const axis = 'xyz'.indexOf(along);
        offsets = offsets.flatMap((offset) =>
            Array.from({ length: count }, (_, i) => {
                const moved = [...offset] as Vec3;
                moved[axis] += (i - (count - 1) / 2) * every;

                return moved;
            }),
        );
    }

    const placed: { world: Vec3; way: Vec3; mount: Mount }[][] = offsets.map(
        (offset) =>
            mounts.map((mount) => ({
                mount,
                world: new Vector3(...mount.at)
                    .applyQuaternion(turn)
                    .add(new Vector3(...part.at))
                    .add(new Vector3(...offset))
                    .toArray() as Vec3,
                way: new Vector3(...mount.facing)
                    .applyQuaternion(turn)
                    .normalize()
                    .toArray() as Vec3,
            })),
    );
    let copies = placed;

    for (const along of part.mirror) {
        const axis = 'xyz'.indexOf(along);
        const flip = (v: Vec3) =>
            v.map((n, i) => (i === axis ? -n : n)) as Vec3;
        copies = [
            ...copies,
            ...copies.map((copy) =>
                copy.map((each) => ({
                    ...each,
                    world: flip(each.world),
                    way: flip(each.way),
                })),
            ),
        ];
    }

    return copies.flatMap((copy, at) =>
        copy.map(({ mount, world, way }) => ({
            ...mount,
            part: part.name,
            copy: at,
            world: world.map((n) => Math.round(n * 1000) / 1000) as Vec3,
            way: way.map((n) => Math.round(n * 1e6) / 1e6) as Vec3,
        })),
    );
}

/** The turn (degrees about x, then y, then z) that points a part's +z along `way`. */
export function turnTo(way: Vec3): Vec3 {
    const q = new Quaternion().setFromUnitVectors(
        new Vector3(0, 0, 1),
        new Vector3(...way).normalize(),
    );
    const e = new Euler().setFromQuaternion(q, 'ZYX');

    return [e.x, e.y, e.z].map(
        (n) => Math.round(((n * 180) / Math.PI) * 1000) / 1000 + 0,
    ) as Vec3;
}

/** The metric size a hole takes: 3.2 mm clears an M3; a thread is its own size. */
export function metricFor(mount: Mount): number {
    const sizes = [2, 2.5, 3, 4, 5, 6, 8];
    const room = mount.kind === 'thread' ? mount.d + 0.05 : mount.d - 0.05;

    return [...sizes].reverse().find((size) => size <= room) ?? 2;
}

const triple = (v: Vec3) =>
    v.map((n) => written(Math.round(n * 1000) / 1000)).join(', ');
const plus = (a: Vec3, b: Vec3, k = 1): Vec3 =>
    a.map((n, i) => n + b[i] * k) as Vec3;
const turned = (v: Vec3) =>
    v.some((n) => Math.abs(n) > 1e-9) ? ` turn ${triple(v)}` : '';

/**
 * The text with part `name` moved so its mount `mine` meets `target`: only
 * moved, not turned, its place written as numbers.
 */
export function snapTo(
    source: string,
    part: Part,
    mine: Placed,
    target: Placed,
): string {
    const by = target.world.map((n, i) => n - mine.world[i]) as Vec3;

    return changePart(source, part.name, (line) => ({
        ...line,
        at: plus(part.at, by).map((n) =>
            written(Math.round(n * 1000) / 1000),
        ) as [string, string, string],
    }));
}

export type Fastening = 'standoffs' | 'screws' | 'through';

/**
 * The text with a fastener at each of these mounts:
 * - standoffs: a male-female hex standoff under each, `length` long, its
 *   threaded top against the mount, its stud through the hole;
 * - screws: a socket head cap screw into each, its head on the face;
 * - through: a screw from the face and a nut on the far side, `length` the
 *   thickness of what it goes through plus the nut.
 * Answers with the text and the names of what was added.
 */
export function fastenAt(
    source: string,
    mounts: Placed[],
    how: Fastening,
    length: number,
    thickness = 3,
): { source: string; names: string[] } {
    let text = source.replace(/\s*$/, '');
    const names: string[] = [];
    const add = (base: string, line: (name: string) => string) => {
        const name = freeName(`${text}\n`, base);
        text = `${text}\n${line(name)}`;
        names.push(name);
    };

    for (const mount of mounts) {
        const m = metricFor(mount);

        if (how === 'standoffs') {
            // Standing away from the face, its top against it
            const at = plus(mount.world, mount.way, length);
            add(
                'standoff',
                (name) =>
                    `${name}: component system:standoff with d = ${written(m)}, length = ${written(length)} at ${triple(at)}${turned(turnTo(mount.way.map((n) => -n) as Vec3))}`,
            );
        } else if (how === 'screws') {
            add(
                'screw',
                (name) =>
                    `${name}: component system:socket_screw with d = ${written(m)}, length = ${written(length)} at ${triple(mount.world)}${turned(turnTo(mount.way))}`,
            );
        } else {
            add(
                'screw',
                (name) =>
                    `${name}: component system:socket_screw with d = ${written(m)}, length = ${written(length)} at ${triple(mount.world)}${turned(turnTo(mount.way))}`,
            );
            const far = plus(mount.world, mount.way, -thickness);
            add(
                'nut',
                (name) =>
                    `${name}: component system:hex_nut with d = ${written(m)} at ${triple(far)}${turned(turnTo(mount.way.map((n) => -n) as Vec3))}`,
            );
        }
    }

    return { source: `${text}\n`, names };
}
