// Shapes made into one outline, as a laser part is drawn: joined, the later
// ones cut out of the first, or only where they overlap -- and an outline
// grown by half the beam's width, so a part comes out at the size drawn.
// The 2D work is Manifold's (its CrossSection, on Clipper2), the same engine
// a 3D design is built with.
import type { Item } from '@/features/boards/model/items';
import { loadManifold } from '@/features/designs/engine/manifold';
import type { Contour, Point } from './outline';
import { boundsOfContours, outlinesOf, pathOf } from './outline';

export type Combine = 'join' | 'cut' | 'overlap';

type Section = {
    delete: () => void;
    isEmpty: () => boolean;
    toPolygons: () => [number, number][][];
};

/** Contours as they come out of Manifold, as plain points. */
const contoursOf = (section: Section): Contour[] =>
    section
        .toPolygons()
        .map((polygon) => polygon.map(([x, y]) => [x, y] as Point));

/**
 * The outline `how` makes of `items`, in the order they are drawn: joined,
 * the first with the rest cut out of it, or where all of them overlap.
 * Answers with its contours in board units; none when nothing is left.
 */
export async function combine(items: Item[], how: Combine): Promise<Contour[]> {
    const { CrossSection } = await loadManifold();
    const made: Section[] = [];
    const keep = <T extends Section>(section: T): T => (
        made.push(section),
        section
    );

    try {
        // Each shape on its own, its holes cut by its own outlines
        const sections = items
            .map((item) => outlinesOf(item).closed)
            .filter((contours) => contours.length > 0)
            .map((contours) =>
                keep(CrossSection.ofPolygons(contours, 'EvenOdd')),
            );

        if (sections.length === 0) {
            return [];
        }

        const [first, ...rest] = sections;
        const result =
            how === 'join'
                ? keep(CrossSection.union(sections))
                : how === 'overlap'
                  ? keep(CrossSection.intersection(sections))
                  : rest.length
                    ? keep(
                          CrossSection.difference(
                              first,
                              keep(CrossSection.union(rest)),
                          ),
                      )
                    : first;

        return result.isEmpty() ? [] : contoursOf(result);
    } finally {
        for (const section of made) {
            section.delete();
        }
    }
}

/**
 * Contours grown by `by` all round, in their own units -- a part's outside grows, its
 * holes shrink -- read with even-odd, so a hole drawn as its own shape inside
 * a plate counts as a hole of it. A miter keeps square corners square.
 */
export async function grown(
    contours: Contour[],
    by: number,
): Promise<Contour[]> {
    if (by === 0 || contours.length === 0) {
        return contours;
    }

    const { CrossSection } = await loadManifold();
    const section = CrossSection.ofPolygons(contours, 'EvenOdd');
    const bigger = section.offset(by, 'Miter', 4);

    try {
        return contoursOf(bigger);
    } finally {
        section.delete();
        bigger.delete();
    }
}

/**
 * Contours as a path item's own fields: where its box is, and its outline
 * inside that box -- for useBoard to make a path of.
 */
export function asPath(contours: Contour[]) {
    const box = boundsOfContours(contours);
    const inside = contours.map((contour) =>
        contour.map(([x, y]) => [x - box.x, y - box.y] as Point),
    );

    return {
        x: box.x,
        y: box.y,
        width: Math.max(1, box.width),
        height: Math.max(1, box.height),
        rotation: 0,
        d: pathOf(inside),
        viewWidth: Math.max(1, box.width),
        viewHeight: Math.max(1, box.height),
    };
}
