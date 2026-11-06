import { REACH } from '@/features/animation/person';

// Left and right read the same (#141). The timeline keys the left shoulder and
// elbow mirrored, as the drawn front-view figure turns them: a left arm raised
// forward is stored negative, a right one positive. Labels and sliders show
// both the same way -- raised forward and bent positive -- while the keys stay
// exactly as stored.
//
// Which tracks, from the rig's maths in person.ts `pose()` (sign = +1 left,
// -1 right):
// - arm:   shoulder = sign * -arm, turned about(X, -shoulder) on both sides,
//          which tips a hanging arm toward +z (forward). Forward is armR > 0
//          but armL < 0: mirrored. armL 90 == armR -90 (both swung back).
// - elbow: elbow = sign * -elbow, about the hinge (forearm x forward), which
//          bends the forearm toward +z on both sides. Bent is elbowR > 0,
//          elbowL < 0: mirrored. REACH agrees: elbowL [-150, 0], elbowR [0, 150].
// - out:   about(Z, sign * (OUT + out - restOut)): the sign is in the rig, so
//          the same out takes either arm the same way out to its own side.
// - twist: about(armAxis, -sign * twist), the axes mirror images: the same
//          twist turns each arm the same way (outward positive).
// - palm:  about(forearm, neutral - sign * palm), the same: palm up positive.
// - leg, knee, ankle: about(X, ...) with no side sign: the same either side.
// - open: a fraction, no direction.
// capture.ts says the same: it writes `sign * -angle` for arm and elbow only,
// and `mirrored()` flips only arm/elbow when it swaps sides.
// Everything else (lean, head, turn, x, camera, the face) has no side.

/** Tracks stored mirrored: shown negated. */
export const MIRRORED: ReadonlySet<string> = new Set(['armL', 'elbowL']);

const flip = (track: string) => (MIRRORED.has(track) ? -1 : 1);

/** A stored key as labels and sliders show it. */
export const shownValue = (track: string, stored: number): number =>
    stored * flip(track) + 0;

/** A shown value (from a slider) as it is stored. */
export const storedValue = (track: string, shown: number): number =>
    shown * flip(track) + 0;

/**
 * A track's range in the shown sense, low to high, for a slider. Its stored
 * range is REACH's unless given (e.g. a slider's own min and max, or
 * -180..180 with the limits off); with neither, it has no limit.
 */
export const shownRange = (
    track: string,
    stored: readonly [number, number] | undefined = REACH[
        track as keyof typeof REACH
    ],
): [number, number] => {
    if (!stored) {
        return [-Infinity, Infinity];
    }

    const [a, b] = [shownValue(track, stored[0]), shownValue(track, stored[1])];

    return a <= b ? [a, b] : [b, a];
};
