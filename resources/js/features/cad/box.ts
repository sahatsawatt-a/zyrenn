// A box to cut from a sheet, its panels joined at the edges by fingers: each
// panel its whole outside size, with notches a sheet thick cut along every
// edge it is joined by. Two panels meeting along an edge cut the same number
// of notches there, one starting with a finger, the other with a notch, so
// they fit; the bottom and the lid keep the corners. Measured in millimetres.
import { loadManifold } from '@/features/designs/engine/manifold';
import type { BoardSpec } from '@/features/designs/lib/enclosure';
import type { Contour, Point } from './outline';

export type BoxChoice = {
    /** The outside, in mm. */
    width: number;
    depth: number;
    height: number;
    thickness: number;
    /** Roughly how long each finger is; the edge is shared out evenly. */
    finger: number;
    /** Without a lid: the top edges straight. */
    open: boolean;
    /** Holes cut in panels by name -- a board's screws, its ports -- in mm on the panel. */
    holes?: Partial<Record<string, Contour[]>>;
};

export type Panel = {
    name: string;
    contours: Contour[];
    width: number;
    height: number;
};

type Edge = 'top' | 'right' | 'bottom' | 'left';
/** Fingers at its ends ("out"), notches at its ends ("in"), or straight. */
type Joint = 'out' | 'in' | null;

/** How many pieces an edge is shared into: odd, so it ends as it starts. */
export const piecesOf = (length: number, finger: number) => {
    const count = Math.max(3, Math.round(length / Math.max(1, finger)));

    return count % 2 ? count : count + 1;
};

/** The notches along one edge of a w × h panel, as rectangles to cut. */
function notches(
    w: number,
    h: number,
    edge: Edge,
    joint: Joint,
    choice: BoxChoice,
): Contour[] {
    if (!joint) {
        return [];
    }

    const along = edge === 'top' || edge === 'bottom' ? w : h;
    const count = piecesOf(along, choice.finger);
    const piece = along / count;
    const t = choice.thickness;
    // Fingers at the ends: notches at the odd pieces; else at the even ones
    const first = joint === 'out' ? 1 : 0;
    const cut: Contour[] = [];
    const box = (x: number, y: number, bw: number, bh: number): Contour => [
        [x, y],
        [x + bw, y],
        [x + bw, y + bh],
        [x, y + bh],
    ];
    // A little past the edge, so no sliver is left standing
    const past = 0.01;

    for (let i = first; i < count; i += 2) {
        const from = i * piece;

        cut.push(
            edge === 'top'
                ? box(from, -past, piece, t + past)
                : edge === 'bottom'
                  ? box(from, h - t, piece, t + past)
                  : edge === 'left'
                    ? box(-past, from, t + past, piece)
                    : box(w - t, from, t + past, piece),
        );
    }

    return cut;
}

/** One panel: its outside less the notches along each edge it is joined by. */
async function panel(
    name: string,
    w: number,
    h: number,
    joints: Record<Edge, Joint>,
    choice: BoxChoice,
): Promise<Panel> {
    const { CrossSection } = await loadManifold();
    const outside = CrossSection.ofPolygons([
        [
            [0, 0],
            [w, 0],
            [w, h],
            [0, h],
        ],
    ]);
    const cuts = [
        ...(Object.keys(joints) as Edge[]).flatMap((edge) =>
            notches(w, h, edge, joints[edge], choice),
        ),
        ...(choice.holes?.[name] ?? []),
    ];
    const notched = cuts.length
        ? CrossSection.difference(
              outside,
              CrossSection.ofPolygons(cuts, 'NonZero'),
          )
        : outside;

    try {
        return {
            name,
            width: w,
            height: h,
            contours: notched
                .toPolygons()
                .map((polygon) => polygon.map(([x, y]) => [x, y] as Point)),
        };
    } finally {
        if (notched !== outside) {
            notched.delete();
        }
        outside.delete();
    }
}

/** The panels of a box, each in its own place from 0, 0 (top left), y down. */
export async function boxPanels(choice: BoxChoice): Promise<Panel[]> {
    const { width: W, depth: D, height: H, open } = choice;
    const lid: Joint = open ? null : 'in';
    // Walls: their bottom (and top) edges notched at the ends -- the bottom
    // and lid keep the corners; the front and back keep the upright edges
    const front = {
        top: lid,
        bottom: 'in',
        left: 'out',
        right: 'out',
    } as const;
    const side = { top: lid, bottom: 'in', left: 'in', right: 'in' } as const;
    const plate = {
        top: 'out',
        bottom: 'out',
        left: 'out',
        right: 'out',
    } as const;

    const panels = [
        await panel('bottom', W, D, plate, choice),
        await panel('front', W, H, front, choice),
        await panel('back', W, H, front, choice),
        await panel('left', D, H, side, choice),
        await panel('right', D, H, side, choice),
    ];

    if (!open) {
        panels.push(await panel('lid', W, D, plate, choice));
    }

    return panels;
}

/**
 * Panels laid out in rows across a sheet `width` wide, `gap` apart, each
 * moved to its place: their contours from the sheet's top left.
 */
export function laidOut(panels: Panel[], width: number, gap = 5): Panel[] {
    let [x, y, row] = [gap, gap, 0];

    return panels.map((one) => {
        if (x > gap && x + one.width > width - gap) {
            x = gap;
            y += row + gap;
            row = 0;
        }

        const placed = {
            ...one,
            contours: one.contours.map((contour) =>
                contour.map(([px, py]) => [px + x, py + y] as Point),
            ),
        };
        x += one.width + gap;
        row = Math.max(row, one.height);

        return placed;
    });
}

// ---- round a board, and built in 3D ----

/** Room from the board's sides to the walls, under it, and above its tallest part. */
export const ROOM = { side: 1, under: 5, above: 5 };

const circle = (x: number, y: number, diameter: number): Contour =>
    Array.from({ length: 24 }, (_, i) => {
        const angle = (2 * Math.PI * i) / 24;

        return [
            x + (diameter / 2) * Math.cos(angle),
            y + (diameter / 2) * Math.sin(angle),
        ] as Point;
    });

const rectangle = (x: number, y: number, w: number, h: number): Contour => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
];

/**
 * A box round a board: its outside size, and the holes its panels need --
 * a screw through the bottom under each of the board's holes, and a hole in
 * the wall for each port, at the height the port stands. Each panel is seen
 * from outside the box, as `assembled` puts it.
 */
export function boxRound(
    board: BoardSpec,
    thickness: number,
    finger: number,
    open = false,
): BoxChoice {
    const t = thickness;
    const W = board.width + 2 * ROOM.side + 2 * t;
    const D = board.depth + 2 * ROOM.side + 2 * t;
    const H =
        t +
        ROOM.under +
        board.thickness +
        board.tallest +
        ROOM.above +
        (open ? 0 : t);
    // The board's top, from the bottom of the box
    const top = t + ROOM.under + board.thickness;
    const holes: Partial<Record<string, Contour[]>> = {
        bottom: board.holes.map((hole) =>
            circle(W / 2 + hole.x, D / 2 - hole.y, hole.diameter),
        ),
    };

    for (const port of board.ports) {
        const panel = {
            front: 'front',
            back: 'back',
            left: 'left',
            right: 'right',
        }[port.edge];
        const across = port.edge === 'front' || port.edge === 'back' ? W : D;
        // Seen from outside: along the front and the right as the board's
        // own axis runs, along the back and the left the other way
        const middle =
            port.edge === 'front' || port.edge === 'right'
                ? across / 2 + port.along
                : across / 2 - port.along;
        const from = top - 0.5;
        const to = top + port.height + 0.5;

        (holes[panel] ??= []).push(
            rectangle(
                middle - port.width / 2 - 0.5,
                H - to,
                port.width + 1,
                to - from,
            ),
        );
    }

    return { width: W, depth: D, height: H, thickness: t, finger, open, holes };
}

/** Where each panel goes, built: its outline as seen from outside, and its turn and place. */
const PLACES = {
    bottom: (W: number, D: number) => ({
        point: (x: number, y: number) => [x - W / 2, D / 2 - y],
        turn: '0, 0, 0',
        at: [0, 0, 0],
        past: [0, 0, -0.1],
    }),
    lid: (W: number, D: number, H: number, t: number) => ({
        point: (x: number, y: number) => [x - W / 2, D / 2 - y],
        turn: '0, 0, 0',
        at: [0, 0, H - t],
        past: [0, 0, -0.1],
    }),
    front: (W: number, D: number, H: number, t: number) => ({
        point: (x: number, y: number) => [x - W / 2, H - y],
        turn: '90, 0, 0',
        at: [0, -D / 2 + t, 0],
        past: [0, 0.1, 0],
    }),
    back: (W: number, D: number, H: number) => ({
        point: (x: number, y: number) => [W / 2 - x, H - y],
        turn: '90, 0, 0',
        at: [0, D / 2, 0],
        past: [0, 0.1, 0],
    }),
    left: (W: number, D: number, H: number) => ({
        point: (x: number, y: number) => [D / 2 - x, H - y],
        turn: '90, 0, 90',
        at: [-W / 2, 0, 0],
        past: [-0.1, 0, 0],
    }),
    right: (W: number, D: number, H: number, t: number) => ({
        point: (x: number, y: number) => [x - D / 2, H - y],
        turn: '90, 0, 90',
        at: [W / 2 - t, 0, 0],
        past: [-0.1, 0, 0],
    }),
} as const;

const r = (value: number) => String(Math.round(value * 100) / 100);

/**
 * The box built, as a 3D design: each panel a sheet thick where it goes, its
 * holes cut through it, in the sheet's colour -- and the board inside, on
 * its standoffs, with its ports, to see that they meet their holes. The lid
 * is lifted off on a slider, to look in.
 */
export function assembled(
    choice: BoxChoice,
    panels: Panel[],
    material: { label: string; colour: string },
    board?: BoardSpec,
): string {
    const { width: W, depth: D, height: H, thickness: t } = choice;
    const lines = [
        `// A ${r(W)} × ${r(D)} × ${r(H)} mm box of ${t} mm ${material.label.toLowerCase()}, built from its panels`,
        `color: ${material.colour}`,
        // The lid lifted off, to see inside; 0 puts it on
        ...(choice.open ? [] : ['let lift = 20 from 0 to 60', '']),
    ];

    for (const panel of panels) {
        const place = PLACES[panel.name as keyof typeof PLACES](W, D, H, t);
        const flat = panel.contours.map((contour) =>
            contour.map(([x, y]) => place.point(x, y)),
        );
        // The panel's outline encloses the most; its holes go the other way round
        const outside = flat.reduce((best, contour) =>
            Math.abs(area(contour)) > Math.abs(area(best)) ? contour : best,
        );
        const way = Math.sign(area(outside));
        const points = (contour: number[][]) =>
            contour.map(([x, y]) => `${r(x)}, ${r(y)}`).join('; ');
        const at = (shift = [0, 0, 0]) =>
            place.at
                .map((value, i) =>
                    panel.name === 'lid' && i === 2
                        ? `${r(value + shift[i])} + lift`
                        : r(value + shift[i]),
                )
                .join(', ');

        flat.filter((contour) => Math.sign(area(contour)) === way).forEach(
            (contour, i) =>
                lines.push(
                    `${panel.name}${i ? i + 1 : ''}: prism ${points(contour)} height ${r(t)} turn ${place.turn} at ${at()}`,
                ),
        );
        flat.filter((contour) => Math.sign(area(contour)) !== way).forEach(
            (contour, i) =>
                lines.push(
                    `${panel.name}_hole${i + 1}: hole prism ${points(contour)} height ${r(t + 0.2)} turn ${place.turn} at ${at(place.past)}`,
                ),
        );
    }

    if (board) {
        const z = t + ROOM.under;

        lines.push(
            '',
            `// ${board.name}, on its standoffs`,
            `pcb: box ${r(board.width)}, ${r(board.depth)}, ${r(board.thickness)} at 0, 0, ${r(z)} color #1f7a3a`,
            ...board.holes.map(
                (hole, i) =>
                    `standoff${i + 1}: cylinder ${r(hole.diameter + 2.5)}, ${r(ROOM.under)} hole ${r(hole.diameter)} at ${r(hole.x)}, ${r(hole.y)}, ${r(t)} color #c0c0c0`,
            ),
            ...board.ports.map((port) => {
                const across = port.edge === 'left' || port.edge === 'right';
                const sign =
                    port.edge === 'left' || port.edge === 'front' ? -1 : 1;
                const x = across ? sign * (board.width / 2 - 3) : port.along;
                const y = across ? port.along : sign * (board.depth / 2 - 3);
                const size = across
                    ? `7, ${r(port.width)}`
                    : `${r(port.width)}, 7`;

                return `${port.name}_port: box ${size}, ${r(port.height)} at ${r(x)}, ${r(y)}, ${r(z + board.thickness)} color #9ca3af`;
            }),
        );
    }

    return `${lines.join('\n')}\n`;
}

/** Twice the area a contour encloses, signed by which way round it goes. */
const area = (contour: number[][]) =>
    contour.reduce((sum, [x, y], i) => {
        const [nx, ny] = contour[(i + 1) % contour.length];

        return sum + x * ny - nx * y;
    }, 0);
