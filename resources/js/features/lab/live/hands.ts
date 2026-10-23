// Hands in front of the camera, followed in the browser: where each one is,
// what shape it makes, how it moves. MediaPipe's gesture recognizer finds
// up to two hands a frame -- 21 points each, which hand it is, and a named
// gesture -- and what is worked out from those points is here, apart from
// the model, so it can be tried without a camera.
//
// Points are as MediaPipe gives them: x and y from 0 to 1 across the
// picture, y downward. Shown mirrored (a camera facing the person), x is
// turned round first, so left and right are as the person sees them.

export type Point = { x: number; y: number; z?: number };

export type Sample = { at: number; x: number; y: number };

export type Swipe = 'left' | 'right' | 'up' | 'down';

/** The bones between the 21 points, to draw a hand by. */
export const BONES: [number, number][] = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [0, 5],
    [5, 6],
    [6, 7],
    [7, 8],
    [5, 9],
    [9, 10],
    [10, 11],
    [11, 12],
    [9, 13],
    [13, 14],
    [14, 15],
    [15, 16],
    [13, 17],
    [0, 17],
    [17, 18],
    [18, 19],
    [19, 20],
];

/** The fingertips: thumb, index, middle, ring, little. */
export const TIPS = [4, 8, 12, 16, 20];

/** MediaPipe's gestures, as people say them. */
export const GESTURES: Record<string, string> = {
    None: 'Hand',
    Closed_Fist: 'Fist',
    Open_Palm: 'Open palm',
    Pointing_Up: 'Pointing up',
    Thumb_Down: 'Thumb down',
    Thumb_Up: 'Thumb up',
    Victory: 'Victory',
    ILoveYou: 'I love you',
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The points as shown: turned round when the picture is mirrored. */
export function shown(points: Point[], mirrored: boolean): Point[] {
    return mirrored ? points.map((p) => ({ ...p, x: 1 - p.x })) : points;
}

/** The middle of the palm: the wrist and the four knuckles, averaged. */
export function palm(points: Point[]): Point {
    const at = [0, 5, 9, 13, 17].map((i) => points[i]);

    return {
        x: at.reduce((sum, p) => sum + p.x, 0) / at.length,
        y: at.reduce((sum, p) => sum + p.y, 0) / at.length,
    };
}

/** How big the hand is in the picture: wrist to the middle knuckle. */
export function size(points: Point[]): number {
    return distance(points[0], points[9]) || 0.0001;
}

/**
 * Whether the thumb and index tips touch, as far as the picture shows:
 * close for the size of the hand -- the nearer the hand, the bigger it is.
 */
export function pinching(points: Point[], was = false): boolean {
    const gap = distance(points[4], points[8]) / size(points);

    // Held a little longer than started, so it does not flicker at the edge
    return was ? gap < 0.42 : gap < 0.3;
}

/**
 * How fast the palm moves, across the picture per second (1 is its whole
 * width in a second), and which way -- in degrees, 0 to the right, 90 up --
 * over the samples of the last quarter second.
 */
export function motion(
    trail: Sample[],
    window = 250,
): { speed: number; angle: number | null } {
    const last = trail.at(-1);

    if (!last) {
        return { speed: 0, angle: null };
    }

    const first = trail.find((s) => last.at - s.at <= window) ?? last;
    const seconds = (last.at - first.at) / 1000;

    if (seconds <= 0) {
        return { speed: 0, angle: null };
    }

    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const speed = Math.hypot(dx, dy) / seconds;

    return {
        speed,
        angle: speed < 0.05 ? null : (Math.atan2(-dy, dx) * 180) / Math.PI,
    };
}

/**
 * A swipe, when the palm has just gone a good way fast in one direction:
 * at least a fifth of the picture within a third of a second, and mostly
 * one way. Null when it has not.
 */
export function swipe(
    trail: Sample[],
    window = 330,
    reach = 0.2,
): Swipe | null {
    const last = trail.at(-1);
    const first = last
        ? trail.find((s) => last.at - s.at <= window)
        : undefined;

    if (!last || !first || first === last) {
        return null;
    }

    const dx = last.x - first.x;
    const dy = last.y - first.y;

    if (Math.hypot(dx, dy) < reach) {
        return null;
    }

    // Mostly one way: twice as far along it as across
    if (Math.abs(dx) >= 2 * Math.abs(dy)) {
        return dx > 0 ? 'right' : 'left';
    }

    if (Math.abs(dy) >= 2 * Math.abs(dx)) {
        return dy > 0 ? 'down' : 'up';
    }

    return null;
}

/** Which fingers are up: each tip farther from the wrist than its middle joint. */
export function fingersUp(points: Point[]): number {
    const wrist = points[0];
    const joints = [3, 6, 10, 14, 18];

    return TIPS.filter(
        (tip, i) =>
            distance(points[tip], wrist) >
            distance(points[joints[i]], wrist) * (i === 0 ? 1.1 : 1.15),
    ).length;
}

/** The newest samples within `keep` ms, the oldest let go. */
export function kept(trail: Sample[], sample: Sample, keep = 1500): Sample[] {
    return [...trail.filter((s) => sample.at - s.at <= keep), sample];
}

/** An arrow for a direction in degrees, for the readout. */
export function arrow(angle: number | null): string {
    if (angle === null) {
        return '·';
    }

    const arrows = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];

    return arrows[Math.round(((angle + 360) % 360) / 45) % 8];
}
