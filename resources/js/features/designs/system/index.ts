// The system's own 3D designs: parts the app draws for everyone -- an AA
// cell, a battery holder, an Arduino Uno -- each kept as a part's record
// (resources/parts/<name>: its part.json says what it is and is rated for,
// its model.design is the design), a part a line as any design is. A design
// uses one whole by its name, "cell: component system:aa_cell", as it would
// another design by its ref_id, so a battery pack is its holder and its
// cells put together.
import type { Components } from '../engine/build';
import { edited } from './edited';

/** How a system design is named where it is used. */
export const SYSTEM = 'system:';

const folder = (path: string) => /\/parts\/([^/]+)\//.exec(path)![1];
const records = import.meta.glob<{ id: string }>(
    '../../../../parts/*/part.json',
    {
        import: 'default',
        eager: true,
    },
);
const models = import.meta.glob<string>('../../../../parts/*/model.design', {
    query: '?raw',
    import: 'default',
    eager: true,
});
// The parts that are the system's designs, by their folder: not the
// breadboard's parts, whose designs are their own (circuits/catalogue.ts)
const ours = new Set(
    Object.entries(records)
        .filter(([, record]) => record.id.startsWith('system:'))
        .map(([path]) => folder(path)),
);
const files = Object.fromEntries(
    Object.entries(models)
        .filter(([path]) => ours.has(folder(path)))
        .map(([path, source]) => [folder(path), source]),
);

/** A design's first line of words: its name, or what it is. */
export const titleOf = (source: string) =>
    /^\s*\/\/\s*(.+)$/m.exec(source)?.[1]?.trim() ?? '';

/** A system design's second line of words: what it is, after its name. */
export const aboutOf = (source: string) =>
    /^\s*\/\/.*\n\s*\/\/\s*(.+)$/m.exec(source)?.[1]?.trim() ?? '';

/** The system's designs, by the name a design uses them by. */
export const SYSTEM_DESIGNS: Components = Object.fromEntries(
    Object.entries(files).map(([name, source]) => [
        `${SYSTEM}${name}`,
        { title: titleOf(source), source, revision: 1 },
    ]),
);

/**
 * The system's designs as they are now: those kept here, and in place of any
 * an admin changed, the change.
 */
export const systemDesigns = (): Components => ({
    ...SYSTEM_DESIGNS,
    ...Object.fromEntries(
        Object.entries(edited.value.designs).filter(([name]) =>
            name.startsWith(SYSTEM),
        ),
    ),
});
