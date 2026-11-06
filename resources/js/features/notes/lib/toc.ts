// A table of contents in a note: a ```toc fence that keeps only which levels
// of heading to show ("levels: 1-3"), never the headings, which are read from
// the note each time it changes. Reading its levels is kept in both places:
// App\Support\Note\NoteToc does it for a note leaving the app, with the same
// cases in NoteTocTest and toc.test.ts.
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

export const TOC_LANGUAGE = 'toc';

export const HEADING_LEVELS = [1, 2, 3, 4, 5, 6] as const;

/** Shown when the block doesn't say, or says nothing it can use. */
export const DEFAULT_LEVELS = [1, 2, 3];

/** Which levels a block's text asks for, lowest first. */
export const readLevels = (source: string): number[] => {
    const line = /^\s*levels\s*:\s*(.*?)\s*$/im.exec(source);

    if (!line) {
        return DEFAULT_LEVELS;
    }

    const levels = new Set<number>();

    for (const part of line[1].split(/[\s,]+/)) {
        const found = /^([1-6])(?:-([1-6]))?$/.exec(part);

        if (found) {
            const from = Number(found[1]);
            const to = Number(found[2] ?? found[1]);

            for (
                let level = Math.min(from, to);
                level <= Math.max(from, to);
                level++
            ) {
                levels.add(level);
            }
        }
    }

    return levels.size ? [...levels].sort((a, b) => a - b) : DEFAULT_LEVELS;
};

/** What the block keeps for these levels: runs shortened, "levels: 1-3,5". */
export const writeLevels = (levels: number[]): string => {
    const sorted = [...new Set(levels)].sort((a, b) => a - b);
    const parts: string[] = [];

    for (let at = 0; at < sorted.length; at++) {
        const from = sorted[at];

        while (sorted[at + 1] === sorted[at] + 1) {
            at++;
        }

        parts.push(from === sorted[at] ? `${from}` : `${from}-${sorted[at]}`);
    }

    return `levels: ${parts.join(',')}`;
};

/** The heading's address on the page, which a PDF's links go to as well. */
export const headingAnchor = (id: string): string => `heading-${id}`;

export interface TocEntry {
    /** Where the heading is in the document now. */
    pos: number;
    level: number;
    text: string;
    /** Its block id, once it has one. */
    id: string | null;
    /** How far in: under the nearest bigger heading shown before it. */
    depth: number;
}

/**
 * The headings to list, in order. One inside a reveal is left out: it is kept
 * out of sight until asked for, and its words may be the answer. So, on paper,
 * is one left out of the PDF: `skip` says which blocks those are.
 */
export const headingsIn = (
    doc: ProseMirrorNode,
    levels: number[],
    {
        leaf = () => '',
        skip = () => false,
    }: {
        /** What a chip in a heading says: a value, a page's name. */
        leaf?: (node: ProseMirrorNode) => string;
        skip?: (node: ProseMirrorNode) => boolean;
    } = {},
): TocEntry[] => {
    const entries: TocEntry[] = [];
    const open: number[] = [];

    doc.descendants((node, pos) => {
        if (node.type.name === 'reveal' || skip(node)) {
            return false;
        }

        if (node.type.name !== 'heading') {
            return true;
        }

        const level = Number(node.attrs.level ?? 1);
        const text = node
            .textBetween(0, node.content.size, undefined, leaf)
            .trim();

        if (text && levels.includes(level)) {
            while (open.length && open[open.length - 1] >= level) {
                open.pop();
            }

            entries.push({
                pos,
                level,
                text,
                id: node.attrs.id ? String(node.attrs.id) : null,
                depth: open.length,
            });
            open.push(level);
        }

        return false;
    });

    return entries;
};
