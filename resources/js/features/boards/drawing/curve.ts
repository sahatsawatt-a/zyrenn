// Words bent along an arc (#208): the path a label's line of words follows
// when its item has a "curve" -- up like a rainbow (positive) or down like a
// smile (negative), -100 to 100, 100 near a whole circle. The arc is as long
// as the words, so they fill it end to end, and it sits in the middle of the
// label's box. A badge's top words curve up and its bottom words down.

/** How much of a circle the strongest curve goes round: a little short of whole. */
const MOST_TURN = 1.9 * Math.PI;

/** How far above the line a letter reaches, against the size of the words. */
const RISE = 0.8;

export type Arc = {
    /** SVG path data, in the label's box, left to right. */
    data: string;
    /** The circle it is part of: its middle and size. */
    radius: number;
    centre: { x: number; y: number };
    /** How far round the circle it goes, in radians. */
    turn: number;
    /** Over the top (a rainbow), or under the bottom (a smile). */
    up: boolean;
    /** How far its middle stands off the line between its ends. */
    sag: number;
};

/**
 * Where along the arc a point `along` from its left end is, and which way
 * a letter standing there turns (radians, clockwise): upright on a rainbow
 * its top points out of the circle, on a smile into it.
 */
export function onArc(arc: Arc, along: number) {
    const angle = along / arc.radius - arc.turn / 2;
    const { x, y } = arc.centre;

    return arc.up
        ? {
              x: x + arc.radius * Math.sin(angle),
              y: y - arc.radius * Math.cos(angle),
              turn: angle,
          }
        : {
              x: x + arc.radius * Math.sin(angle),
              y: y + arc.radius * Math.cos(angle),
              turn: -angle,
          };
}

/**
 * The arc words `wide` across (as written straight) follow, bent by `curve`,
 * in a box `width` x `height`; null when they are not bent at all.
 */
export function arcFor(
    curve: number | undefined,
    wide: number,
    size: number,
    width: number,
    height: number,
): Arc | null {
    const bend = Math.max(-100, Math.min(100, curve ?? 0));

    if (Math.abs(bend) < 1 || wide <= 0) {
        return null;
    }

    const turn = (Math.abs(bend) / 100) * MOST_TURN;
    const radius = wide / turn;
    const half = turn / 2;
    const sag = radius * (1 - Math.cos(half));
    const reach = radius * Math.sin(half);
    const middle = width / 2;
    // The words and the arc together, laid in the middle of the box: the
    // letters stand above the line in either case
    const tall = sag + size * RISE;
    const first = (height - tall) / 2 + size * RISE;
    const ends = bend > 0 ? first + sag : first;
    const large = turn > Math.PI ? 1 : 0;
    // Over the top for a rainbow, under the bottom for a smile
    const sweep = bend > 0 ? 1 : 0;
    const at = (n: number) => Math.round(n * 100) / 100;

    return {
        centre: {
            x: middle,
            // Below the top of a rainbow, above the foot of a smile
            y: bend > 0 ? first + radius : first + sag - radius,
        },
        turn,
        up: bend > 0,
        data:
            `M${at(middle - reach)} ${at(ends)} ` +
            `A${at(radius)} ${at(radius)} 0 ${large} ${sweep} ${at(middle + reach)} ${at(ends)}`,
        radius,
        sag,
    };
}
