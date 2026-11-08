// A design made ready to show as a build guide (#156): each part built on
// its own with the holes that cut it, in its colours, split into its copies
// -- so each copy can fly in, and move apart, by itself -- and the steps
// they go in by.
import type { Components, MeshData } from '../engine/build';
import { buildDesign } from '../engine/build';
import type { Part } from '../lang/evaluate';
import { SYSTEM, SYSTEM_DESIGNS } from '../system';
import { LIBRARY } from '../system/library';
import { boxOf, copyBoxes, splitCopies } from './copies';
import type { About, Box, Step } from './steps';
import { copiesOf, guideParts, planSteps } from './steps';

export type GuidePiece = {
    color: string | null;
    mesh: MeshData;
    clear: boolean;
};

/** One copy of a part: its pieces, by colour, and its box, in the design's units. */
export type GuideCopy = {
    key: string;
    part: string;
    pieces: GuidePiece[];
    box: Box;
};

export type Guide = { copies: GuideCopy[]; steps: Step[] };

/** What a library part is, for the steps; a system part not in the library is a board. */
export function libraryAbout(ref: string): About {
    const part = LIBRARY.find((each) => each.ref === ref);

    if (part) {
        return {
            title: part.title,
            group: part.group,
            piece: part.piece,
            sizes: part.sizes,
        };
    }

    return ref.startsWith(SYSTEM)
        ? {
              title: SYSTEM_DESIGNS[ref]?.title || ref.slice(SYSTEM.length),
              group: 'Electronics',
              piece: false,
              sizes: [],
          }
        : null;
}

const scaledBox = (box: Box, by: number): Box => ({
    min: box.min.map((v) => v * by) as Box['min'],
    max: box.max.map((v) => v * by) as Box['max'],
});

/** The guide of a design's parts as worked out. */
export async function buildGuide(
    parts: Part[],
    mmPerUnit = 1,
    components: Components = {},
): Promise<Guide> {
    const copies: GuideCopy[] = [];
    const boxes: Record<string, Box[]> = {};

    for (const [at, part] of parts.entries()) {
        if (part.hole || part.ghost) {
            continue;
        }

        // On its own with the holes after it: cut as the design cuts it
        const own = await buildDesign(
            [part, ...parts.slice(at + 1).filter((later) => later.hole)],
            mmPerUnit,
            components,
        );
        const pieces: GuidePiece[] = [
            ...own.pieces.map((piece) => ({ ...piece, clear: false })),
            ...own.clears.flatMap((clear) =>
                clear.pieces.map((piece) => ({ ...piece, clear: true })),
            ),
        ];

        if (!pieces.length) {
            continue;
        }

        // Its copies: where one is, from the part built once, uncopied
        let split = [pieces];

        if (copiesOf(part) > 1) {
            const one = await buildDesign(
                [{ ...part, repeat: [], mirror: [] }],
                mmPerUnit,
                components,
            );

            if (one.box) {
                const where = copyBoxes(one.box, part);
                split = where.map(() => []);

                for (const piece of pieces) {
                    splitCopies(piece.mesh, where).forEach((mesh, i) =>
                        split[i].push({ ...piece, mesh }),
                    );
                }
            }
        }

        boxes[part.name] = [];
        split.forEach((list, i) => {
            const kept = list.filter((piece) => piece.mesh.index.length);
            const found = kept
                .map((piece) => boxOf(piece.mesh))
                .filter((box): box is Box => !!box);

            if (!found.length) {
                return;
            }

            const box: Box = {
                min: [0, 1, 2].map((k) =>
                    Math.min(...found.map((b) => b.min[k])),
                ) as Box['min'],
                max: [0, 1, 2].map((k) =>
                    Math.max(...found.map((b) => b.max[k])),
                ) as Box['max'],
            };
            copies.push({
                key: `${part.name}#${i}`,
                part: part.name,
                pieces: kept,
                box,
            });
            boxes[part.name].push(scaledBox(box, mmPerUnit));
        });
    }

    const steps = planSteps(
        guideParts(
            parts,
            boxes,
            libraryAbout,
            (ref) => components[ref]?.title ?? null,
        ),
    );

    return { copies, steps };
}
