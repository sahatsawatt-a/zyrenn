// Outlines drawn on a CAD board, made into a 3D design: each outside a prism
// as thick as the sheet, each hole cut through it after -- so a plate drawn
// for the laser can be seen, sized in 3D with the rest of a build, or
// printed instead. Written as a design's text (features/designs/lang).
import { written } from '@/features/designs/lang/edit';
import { UNITS_PER_MM } from './context';
import type { Contour, Point } from './outline';
import { boundsOfContours, signedArea } from './outline';

/** The contour enclosing the most: always an outside. */
const largest = (contours: Contour[]) =>
    contours.reduce((best, contour) =>
        Math.abs(signedArea(contour)) > Math.abs(signedArea(best))
            ? contour
            : best,
    );

/**
 * A design's text for `contours` (board units, y down, read even-odd as one
 * joined outline gives them): centred, in millimetres, y up, `thickness` high.
 */
export function designOf(
    contours: Contour[],
    thickness: number,
    title: string,
    colour: string | null = null,
): string {
    const box = boundsOfContours(contours);
    const middle = [box.x + box.width / 2, box.y + box.height / 2];
    // Millimetres from the middle, y up
    const flipped: Contour[] = contours.map((contour) =>
        contour.map(([x, y]): Point => [
            (x - middle[0]) / UNITS_PER_MM,
            (middle[1] - y) / UNITS_PER_MM,
        ]),
    );
    // A contour's way round tells an outside from a hole: Manifold gives
    // outsides one way and holes the other, and turning y over keeps that
    const outside = Math.sign(signedArea(largest(flipped)));
    const solids = flipped.filter(
        (contour) => Math.sign(signedArea(contour)) === outside,
    );
    const holes = flipped.filter(
        (contour) => Math.sign(signedArea(contour)) !== outside,
    );
    const points = (contour: Contour) =>
        contour.map(([x, y]) => `${written(x)}, ${written(y)}`).join('; ');
    const lines = [
        `// ${title.replace(/\n/g, ' ')}: drawn on a laser board`,
        `let thickness = ${written(thickness)} from 1 to 20 step 0.5`,
        ...(colour ? [`color: ${colour}`] : []),
        '',
        ...solids.map(
            (contour, i) =>
                `outline${i + 1}: prism ${points(contour)} height thickness`,
        ),
        // Through the whole thickness and a little past it
        ...holes.map(
            (contour, i) =>
                `hole${i + 1}: hole prism ${points(contour)} height thickness + 0.2 at 0, 0, -0.1`,
        ),
    ];

    return `${lines.join('\n')}\n`;
}
