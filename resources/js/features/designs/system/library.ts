// The system's parts as a library to pick from in a design (#150): the
// electronic ones (an Uno, an AA cell) and the mechanical ones (servos,
// motors, wheels, nuts and bolts, bearings, frames), each by its group. A
// part comes into a design as one line, "component system:<name>"; one
// sized by the user ("with d = 4, length = 20") at a size picked; one that
// moves (a servo, a geared motor) as a kit -- its body, the piece that
// moves, and a joint carrying it -- ready to try as a robot (#144).
import { written } from '../lang/edit';
import { freeName } from '../lang/edit';
import type { JointKind } from '../lang/robot';
import type { MountRecord } from './mounts';
import { setRobotLine, writeJoint } from '../lang/robotEdit';
import { SYSTEM, SYSTEM_DESIGNS, aboutOf } from './index';

type Vec3 = [number, number, number];

export type Kit = {
    moves: { ref: string; at: Vec3; turn?: Vec3 };
    joint: {
        kind: JointKind;
        axis: 'x' | 'y' | 'z';
        at: Vec3;
        from?: number;
        to?: number;
        torque?: number;
        speed?: number;
        /** A passive joint (a door hinge) has none; else a servo or a DC motor. */
        motor?: 'servo' | 'dc' | 'none';
    };
};

export type Size = { label: string; with: Record<string, number> };

type Record_ = {
    id: string;
    kind?: string;
    group?: string;
    use?: string;
    sizes?: Size[];
    kit?: Kit;
    piece?: boolean;
    mounts?: MountRecord[];
};

export type LibraryPart = {
    ref: string;
    /** Its folder's name: "sg90". */
    name: string;
    title: string;
    about: string;
    group: string;
    use: string;
    sizes: Size[];
    kit: Kit | null;
    /** Comes with a body (a horn, a wheel): offered after the rest. */
    piece: boolean;
    /** Where it fastens (#152): its holes, threads, shafts. */
    mounts: MountRecord[];
};

/** The groups, in the order the library shows them. */
export const GROUPS = [
    'Motors and servos',
    'Wheels and casters',
    'Screws and bolts',
    'Nuts and washers',
    'Standoffs and inserts',
    'Bearings and shafts',
    'Frames and brackets',
    'Pulleys and gears',
    'Electronics',
];

const records = import.meta.glob<Record_>('../../../../parts/*/part.json', {
    import: 'default',
    eager: true,
});

/** Every system part with a design, as the library offers it. */
export const LIBRARY: LibraryPart[] = Object.values(records)
    .filter(
        (record) => record.id?.startsWith(SYSTEM) && SYSTEM_DESIGNS[record.id],
    )
    .map((record) => {
        const design = SYSTEM_DESIGNS[record.id];

        return {
            ref: record.id,
            name: record.id.slice(SYSTEM.length),
            title: design.title || record.id.slice(SYSTEM.length),
            about: aboutOf(design.source),
            group: record.group ?? 'Electronics',
            use: record.use ?? '',
            sizes: record.sizes ?? [],
            kit: record.kit ?? null,
            piece: !!record.piece,
            mounts: record.mounts ?? [],
        };
    })
    .sort(
        (a, b) =>
            GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) ||
            Number(a.piece) - Number(b.piece) ||
            a.title.localeCompare(b.title),
    );

/** The library's parts whose words have all of these in them. */
export const findParts = (query: string, parts = LIBRARY) => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);

    return parts.filter((part) => {
        const said =
            `${part.title} ${part.about} ${part.group} ${part.name} ${part.use}`.toLowerCase();

        return words.every((word) => said.includes(word));
    });
};

const plus = (a: Vec3, b: Vec3): string =>
    a.map((n, i) => written(n + b[i])).join(', ');

const triple = (v: Vec3) => v.map(written).join(', ');

/**
 * The text with a library part placed at `at`: as one line, at a size when
 * one is picked, or -- a part that moves -- as its kit. Answers with the
 * text and the name of the part placed.
 */
export function placePart(
    source: string,
    part: LibraryPart,
    at: Vec3,
    size?: Size,
): { source: string; name: string } {
    const name = freeName(source, part.name);
    const sized = size
        ? ` with ${Object.entries(size.with)
              .map(([key, value]) => `${key} = ${written(value)}`)
              .join(', ')}`
        : '';
    let text = `${source.replace(/\s*$/, '')}\n${name}: component ${part.ref}${sized} at ${triple(at)}\n`;

    if (!part.kit) {
        return { source: text, name };
    }

    const { moves, joint } = part.kit;
    const stem = moves.ref.slice(SYSTEM.length).replace(`${part.name}_`, '');
    const piece = freeName(text, `${name}_${stem || 'moving'}`);
    const turn =
        moves.turn && moves.turn.some(Boolean)
            ? ` turn ${triple(moves.turn)}`
            : '';
    text = `${text}${piece}: component ${moves.ref} at ${plus(at, moves.at)}${turn}\n`;

    const jointName = freeName(text, `${name}_joint`);
    text = setRobotLine(
        text,
        jointName,
        writeJoint({
            name: jointName,
            kind: joint.kind,
            axis: joint.axis,
            at: plus(at, joint.at).split(', ') as [string, string, string],
            from:
                joint.kind === 'wheel' || joint.from === undefined
                    ? null
                    : written(joint.from),
            to:
                joint.kind === 'wheel' || joint.to === undefined
                    ? null
                    : written(joint.to),
            parts: [piece],
            on: null,
            motor: joint.motor ?? (joint.kind === 'wheel' ? 'dc' : 'servo'),
            torque: joint.torque === undefined ? null : written(joint.torque),
            speed: joint.speed === undefined ? null : written(joint.speed),
        }),
    );

    return { source: text, name };
}
