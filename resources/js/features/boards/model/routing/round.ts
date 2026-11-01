// An elbow taken round the items in its way: the plain elbow while it passes
// clear, else the way the search finds, remembered between drawings.
import { symbolOf } from '../../circuit/symbols';
import { simplified, STUB } from '../connectors/elbow';
import type { Ends } from '../connectors/ends';
import { JUMPER_STUB, onRealPart } from '../connectors/jumpers';
import type { Box, Point } from './boxes';
import { boxOf, grown, holds, meet, runThrough, spanOf } from './boxes';
import type { Obstacle } from './obstacles';
import { MARGIN } from './obstacles';
import { OUTWARDS, search, STEPS } from './search';

/** How close a plain elbow may pass an item before it is taken round it. */
const NEAR = 6;

/** How far round the ends a search for a way looks, at the least. */
const REACH = 80;

/** How many routes are remembered between one drawing and the next. */
const REMEMBERED = 4000;

/** Routes worked out before, by everything they depended on. */
const remembered = new Map<string, Point[] | null>();

/**
 * An elbow's way from one end to the other round what is in it. The plain
 * elbow when it passes clear of everything -- most lines do, and keep the
 * look they always had -- and otherwise the cheapest way round, keeping
 * MARGIN from each item. An item lying over either end (a box drawn round a
 * group, words on a card) is not in the way: the line starts inside it.
 */
export const routeRound = (
    ends: Ends,
    plain: Point[],
    near: (box: Box) => Obstacle[],
): Point[] => {
    const { start, end, fromSide, toSide, fromHost, toHost } = ends;
    const stub = onRealPart(ends) ? JUMPER_STUB : STUB;

    if (!fromSide || !toSide) {
        return plain;
    }

    const out = {
        x: start.x + STEPS[OUTWARDS[fromSide]].x * stub,
        y: start.y + STEPS[OUTWARDS[fromSide]].y * stub,
    };
    const back = {
        x: end.x + STEPS[OUTWARDS[toSide]].x * stub,
        y: end.y + STEPS[OUTWARDS[toSide]].y * stub,
    };
    const hosts = [fromHost, toHost].flatMap((host) =>
        host ? [boxOf(host)] : [],
    );
    // What lies over a line's own shape is not in its way -- the words on a
    // card, a box drawn round a group -- but the parts pushed into a
    // breadboard are, for the jumpers between its holes to go round
    const covering = [fromHost, toHost].flatMap((host) =>
        host && symbolOf(host.symbol)?.role !== 'breadboard'
            ? [boxOf(host)]
            : [],
    );
    const inTheWay = (obstacle: Obstacle) =>
        obstacle.id !== fromHost?.id &&
        obstacle.id !== toHost?.id &&
        // A used hole by the line's own end is the one it is plugged into
        !holds(grown(obstacle.box, 1), start) &&
        !holds(grown(obstacle.box, 1), end) &&
        !covering.some((host) => meet(host, obstacle.box)) &&
        !holds(grown(obstacle.box, obstacle.margin), out) &&
        !holds(grown(obstacle.box, obstacle.margin), back);

    // The plain elbow, checked against everything near it -- and against its
    // own shapes, which it may not double back through
    const plainBlocked = () => {
        const checked = [
            ...near(grown(spanOf(plain), NEAR))
                .filter(inTheWay)
                .map((obstacle) =>
                    grown(obstacle.box, Math.min(NEAR, obstacle.margin)),
                ),
            ...hosts,
        ];

        // The first and last runs leave and reach their shapes: from inside
        // one (a breadboard's hole) a run may cross it; from a pin on its
        // edge, back across it is through it
        const leaves = (box: Box, index: number) =>
            hosts.includes(box) &&
            ((index === 0 && holds(box, plain[0])) ||
                (index === plain.length - 2 &&
                    holds(box, plain[plain.length - 1])));

        return plain
            .slice(1)
            .some((point, index) =>
                checked.some(
                    (box) =>
                        !leaves(box, index) &&
                        runThrough(plain[index], point, box),
                ),
            );
    };

    if (!plainBlocked()) {
        return plain;
    }

    // What lies around both ends, and around whatever of that is in the way
    let bounds = grown(spanOf([out, back]), REACH);
    let found: Obstacle[] = [];

    for (let round = 0; round < 3; round++) {
        found = near(bounds).filter(inTheWay);

        const wider = found.reduce(
            (box, obstacle) => ({
                left: Math.min(box.left, obstacle.box.left - REACH),
                top: Math.min(box.top, obstacle.box.top - REACH),
                right: Math.max(box.right, obstacle.box.right + REACH),
                bottom: Math.max(box.bottom, obstacle.box.bottom + REACH),
            }),
            bounds,
        );

        if (
            wider.left === bounds.left &&
            wider.top === bounds.top &&
            wider.right === bounds.right &&
            wider.bottom === bounds.bottom
        ) {
            break;
        }

        bounds = wider;
    }

    const boxes = [
        ...found.map((obstacle) => grown(obstacle.box, obstacle.margin)),
        // Its own shapes too, so it goes round them rather than back through
        // -- kept nearer than its stub reaches, or a jumper's short stub
        // would start inside the margin and the shape be no obstacle at all
        ...hosts
            .map((host) => grown(host, Math.min(MARGIN, stub - 2)))
            .filter((box) => !holds(box, out) && !holds(box, back)),
    ];
    const key = JSON.stringify([out, back, fromSide, toSide, boxes, bounds]);

    if (!remembered.has(key)) {
        if (remembered.size >= REMEMBERED) {
            remembered.clear();
        }

        remembered.set(
            key,
            search(
                out,
                OUTWARDS[fromSide],
                back,
                (OUTWARDS[toSide] + 2) % 4,
                boxes,
                bounds,
            ),
        );
    }

    const way = remembered.get(key);

    return way ? simplified([start, ...way, end]) : plain;
};
