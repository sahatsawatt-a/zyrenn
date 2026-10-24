// The system's own 3D designs: parts the app draws for everyone -- an AA
// cell, a battery holder, an Arduino Uno -- kept with the code as .design
// files, a part a line as any design is. A design uses one whole by its
// name, "cell: component system:aa_cell", as it would another design by its
// ref_id, so a battery pack is its holder and its cells put together.
import type { Components } from '../engine/build';
import { edited } from './edited';

/** How a system design is named where it is used. */
export const SYSTEM = 'system:';

const files = import.meta.glob<string>('./*.design', {
    query: '?raw',
    import: 'default',
    eager: true,
});

/** A design's first line of words: its name, or what it is. */
export const titleOf = (source: string) =>
    /^\s*\/\/\s*(.+)$/m.exec(source)?.[1]?.trim() ?? '';

/** A system design's second line of words: what it is, after its name. */
export const aboutOf = (source: string) =>
    /^\s*\/\/.*\n\s*\/\/\s*(.+)$/m.exec(source)?.[1]?.trim() ?? '';

/** The system's designs, by the name a design uses them by. */
export const SYSTEM_DESIGNS: Components = Object.fromEntries(
    Object.entries(files).map(([path, source]) => [
        `${SYSTEM}${path.replace(/^\.\/|\.design$/g, '')}`,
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
