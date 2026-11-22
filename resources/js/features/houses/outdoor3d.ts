// What dresses a building's outside (#140): its name on a backlit sign, a
// panel of dark ribbed cladding to set it on, steel canopies with downlights
// over its doors, lights on its walls and in bollards along its walk, planters
// of grasses and clipped box, and trees with a crown of many leaf masses.
// Lit parts glow, so it reads at night as well as by day.
//
// Each draws into Parts in the piece's own box: x across its width, y up
// from its foot (a wall-hung piece is lifted by its `lift`), z from its back
// (0, against the wall) to its front (d).
import {
    BoxGeometry,
    ExtrudeGeometry,
    IcosahedronGeometry,
    PlaneGeometry,
    Shape,
} from 'three';
import type { Parts } from './furniture3d';
import type { HouseMaterials } from './materials';

type Size = { w: number; d: number; h: number };

const STEEL = { roughness: 0.4, metalness: 0.6 };

/** A backlit fascia sign: a slim dark box, its face the words lit from behind. */
export function wallSign(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    words: string,
) {
    const box = m.plain('#1c2433', { roughness: 0.5, metalness: 0.3 });
    p.box(box, 0, w, 0, h, 0, d - 0.005);
    p.add(
        new PlaneGeometry(w - 0.04, h - 0.04),
        m.fasciaFace(
            words || 'SELF STORAGE',
            (w - 0.04) / Math.max(h - 0.04, 0.01),
        ),
        w / 2,
        h / 2,
        d,
    );
}

/** Ribbed metal cladding, dark: a panel of it hung on the wall. */
export function cladding(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#2b2f35',
) {
    p.box(m.finish('metal', colour), 0, w, 0, h, 0, d);
    // A crisp flashing along its top and sides
    const trim = m.plain('#1d2025', STEEL);
    p.box(trim, -0.02, w + 0.02, h - 0.05, h, 0, d + 0.02);
    p.box(trim, -0.02, 0.02, 0, h, 0, d + 0.02);
    p.box(trim, w - 0.02, w + 0.02, 0, h, 0, d + 0.02);
}

/**
 * A canopy over a door: a flat steel slab off the wall, a white fascia
 * along its edge, held by two rods up to the wall, downlights under it.
 */
export function canopy(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const steel = m.plain('#2f3338', STEEL);
    const fascia = m.plain('#eceae6', { roughness: 0.4 });
    const slab = Math.min(h, 0.2);
    p.box(steel, 0, w, 0, slab, 0, d);
    p.box(fascia, -0.01, w + 0.01, 0, slab, d - 0.04, d + 0.005);
    // Its tie rods: from the front corners up to the wall, 1 m above
    const rise = 1.0;
    const length = Math.hypot(rise, d);
    const angle = Math.atan2(d, rise);

    for (const x of [0.25, w - 0.25]) {
        const rod = new BoxGeometry(0.025, length, 0.025);
        rod.rotateX(-angle);
        p.add(rod, steel, x, slab + rise / 2, d / 2);
    }

    // Downlights in its soffit
    const across = Math.max(1, Math.round(w / 1.4));

    for (let k = 0; k < across; k++) {
        const x = (w * (k + 0.5)) / across;
        p.box(
            m.lamp(),
            x - 0.07,
            x + 0.07,
            -0.004,
            0,
            d / 2 - 0.07,
            d / 2 + 0.07,
        );
    }
}

/** A wall light: a dark housing, its lens glowing downward. */
export function wallLight(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const body = m.plain('#24272c', STEEL);
    p.box(body, 0, w, 0.02, h, 0, d);
    p.box(m.lamp(), 0.02, w - 0.02, 0, 0.02, 0.03, d - 0.02);
}

/** A bollard light: a slim dark post, a band of light near its top. */
export function bollardLight(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const body = m.plain('#2a2d32', STEEL);
    const r = Math.min(w, d) / 2;
    p.post(body, w / 2, d / 2, r, 0, h - 0.18, r, 20);
    p.post(m.lamp(), w / 2, d / 2, r * 0.92, h - 0.18, h - 0.06, r * 0.92, 20);
    p.post(body, w / 2, d / 2, r, h - 0.06, h, r, 20);
}

/**
 * A planter: a charcoal trough with a pale stone cap, filled -- a low carpet
 * of ground cover so no earth shows, clipped box balls, and tufts of grass
 * between them, a few with flowers.
 */
export function planter(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#4e7a3f',
) {
    const trough = m.plain('#33363b', { roughness: 0.8 });
    const cap = m.plain('#d9d6cf', { roughness: 0.6 });
    const cover = m.plain('#3f6a37', { roughness: 0.9 });
    const box = m.plain('#2f5a2f', { roughness: 0.85 });
    const grass = [colour, '#7a9a55', '#c2b07a'].map((c) =>
        m.plain(c, { roughness: 0.7 }),
    );
    const flower = m.plain('#e8e4f2', { roughness: 0.6 });
    const rim = Math.min(h * 0.75, 0.55);
    p.box(trough, 0, w, 0, rim - 0.04, 0, d);
    p.box(cap, -0.03, w + 0.03, rim - 0.04, rim, -0.03, d + 0.03);

    // The ground cover: soft mounds the length of it
    for (let x = 0.12; x < w - 0.08; x += 0.22) {
        const mound = new IcosahedronGeometry(0.16, 1);
        mound.scale(1, 0.45, (d - 0.1) / 0.32);
        p.add(mound, cover, x, rim - 0.01, d / 2);
    }

    const spots = Math.max(2, Math.round(w / 0.45));

    for (let k = 0; k < spots; k++) {
        const x = (w * (k + 0.5)) / spots;

        if (k % 2) {
            // A clipped box ball
            const r = Math.min(d / 2 - 0.04, 0.2);
            p.add(new IcosahedronGeometry(r, 2), box, x, rim + r * 0.75, d / 2);
            continue;
        }

        // A tuft of grass: blades fanning out of one spot
        for (let b = 0; b < 22; b++) {
            const a = b * 2.399963 + k;
            const tall = 0.4 + ((b * 7 + k) % 5) * 0.07;
            const blade = new BoxGeometry(0.012, tall, 0.004);
            blade.translate(0, tall / 2, 0);
            blade.rotateX(-(0.2 + ((b * 3) % 4) * 0.1));
            blade.rotateY(a);
            p.add(blade, grass[b % 3], x, rim - 0.02, d / 2);
        }

        // Some in flower: small heads at their tips
        if (k % 4 === 0) {
            for (let f = 0; f < 5; f++) {
                const a = f * 1.3 + k;
                p.add(
                    new IcosahedronGeometry(0.03, 0),
                    flower,
                    x + Math.cos(a) * 0.12,
                    rim + 0.5 + (f % 2) * 0.06,
                    d / 2 + Math.sin(a) * 0.08,
                );
            }
        }
    }
}

/**
 * A tree: a slim trunk dividing into boughs, and a crown of many leaf
 * masses in two greens, fuller at the middle -- not a few balls.
 */
export function tree(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#4a6f3a',
) {
    const bark = m.plain('#5d4a3a', { roughness: 0.95 });
    const greens = [colour, '#3e5f33', '#5b8045'].map((c) =>
        m.plain(c, { roughness: 0.85 }),
    );
    const crown = Math.min(w, d) / 2;
    const cx = w / 2;
    const cz = d / 2;
    const trunk = Math.max(0.08, crown * 0.05);
    p.post(bark, cx, cz, trunk, 0, h * 0.5, trunk * 0.75, 10);

    // Boughs out from the trunk's top
    for (let k = 0; k < 4; k++) {
        const a = k * 1.6 + 0.4;
        const bough = new BoxGeometry(trunk * 0.9, crown * 0.6, trunk * 0.9);
        bough.translate(0, crown * 0.3, 0);
        bough.rotateZ(0.6);
        bough.rotateY(a);
        p.add(bough, bark, cx, h * 0.45, cz);
    }

    // The crown: masses on a squashed sphere round its middle, one at its heart
    const middle = h * 0.68;
    const masses = 22;

    for (let k = 0; k < masses; k++) {
        const t = (k + 0.5) / masses;
        const up = 1 - 2 * t;
        const ring = Math.sqrt(1 - up * up);
        const a = k * 2.399963;
        const r = crown * (0.28 + ((k * 7) % 5) * 0.035);
        p.add(
            new IcosahedronGeometry(r, 1),
            greens[k % 3],
            cx + Math.cos(a) * ring * crown * 0.68,
            middle + up * (h - middle) * 0.62,
            cz + Math.sin(a) * ring * crown * 0.68,
        );
    }

    p.add(new IcosahedronGeometry(crown * 0.62, 1), greens[1], cx, middle, cz);
}

/**
 * Steps up to a door on a raised floor: a landing at the floor's height
 * against the wall (its back), then a flight down to the ground at its
 * front -- risers of about 15 cm, treads of stone with a dark anti-slip
 * nosing, and a steel handrail down either side.
 */
export function entrySteps(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#c9c5bd',
) {
    const body = m.finish('concrete');
    const stone = m.plain(colour, { roughness: 0.7 });
    const nosing = m.plain('#34363a', { roughness: 0.9 });
    const steel = m.plain('#3d3f42', STEEL);
    const risers = Math.max(1, Math.round(h / 0.15));
    const treads = risers - 1;
    // A landing of 1.2 m if it can be had, treads of 25 to 35 cm
    const going =
        treads > 0 ? Math.min(0.35, Math.max(0.25, (d - 1.2) / treads)) : 0;
    const landing = Math.max(0.3, d - treads * going);
    const top = 0.02;

    // Each block solid to the ground, stone laid on it
    const block = (z0: number, z1: number, y: number) => {
        p.box(body, 0, w, 0, y - top, z0, z1);
        p.box(stone, 0, w, y - top, y, z0, z1);
        p.box(nosing, 0.05, w - 0.05, y - 0.004, y + 0.002, z1 - 0.05, z1);
    };

    block(0, landing, h);

    for (let i = 1; i <= treads; i++) {
        block(
            landing + (i - 1) * going,
            landing + i * going,
            (h * (risers - i)) / risers,
        );
    }

    // Handrails 90 cm up: level over the landing, then down with the flight
    // to a post past the last step
    const end = Math.min(d, landing + treads * going);
    const sides = [0.06, w - 0.06];

    for (const x of sides) {
        const level = new BoxGeometry(0.04, 0.04, landing);
        p.add(level, steel, x, h + 0.9, landing / 2);

        if (treads > 0) {
            const run = end - landing;
            const fall = h - h / risers;
            const length = Math.hypot(run, fall);
            const slope = new BoxGeometry(0.04, 0.04, length);
            slope.rotateX(Math.atan2(fall, run));
            p.add(slope, steel, x, h + 0.9 - fall / 2, landing + run / 2);
        }

        for (const z of [0.05, landing, end - 0.05]) {
            const under =
                z <= landing
                    ? h
                    : (h * (risers - Math.ceil((z - landing) / going))) /
                      risers;
            const at =
                z <= landing
                    ? h + 0.9
                    : h +
                      0.9 -
                      ((z - landing) / Math.max(end - landing, 0.01)) *
                          (h - h / risers);
            p.post(steel, x, z, 0.02, under, at);
        }
    }
}

/**
 * A ramp up to a door: a wedge of brushed concrete from the ground at its
 * front to the floor at its back, a yellow kerb line along each edge.
 */
export function ramp(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#9a9892',
) {
    const deck = m.plain(colour, { roughness: 0.95 });
    const yellow = m.plain('#f2c200', { roughness: 0.6 });
    // Its side: ground at the front (z = d), the floor's height at the back
    const side = new Shape();
    side.moveTo(0, 0);
    side.lineTo(0, h);
    side.lineTo(d, 0);
    side.closePath();
    const wedge = new ExtrudeGeometry(side, { depth: w, bevelEnabled: false });
    wedge.rotateY(-Math.PI / 2);
    p.add(wedge, deck, w, 0, 0);

    const slant = Math.hypot(h, d);
    const tilt = Math.atan2(h, d);

    for (const x of [0.06, w - 0.06]) {
        const line = new BoxGeometry(0.1, 0.006, slant);
        line.rotateX(tilt);
        p.add(line, yellow, x, h / 2 + 0.004, d / 2);
    }
}

/**
 * A CCTV camera on the wall: a plate, an arm out from it and a bullet
 * housing tipped down at what it watches, its lens ringed by infrared lights
 * and a small lamp to say it is recording.
 */
export function cctvCamera(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const white = m.plain('#eef0f2', { roughness: 0.35 });
    const dark = m.plain('#16181b', { roughness: 0.2, metalness: 0.3 });
    p.box(white, w / 2 - 0.06, w / 2 + 0.06, h - 0.12, h, 0, 0.02);
    p.box(
        white,
        w / 2 - 0.02,
        w / 2 + 0.02,
        h - 0.08,
        h - 0.04,
        0.02,
        d * 0.45,
    );
    // The housing, its sunshade over it, tipped 20 degrees down
    const tip = 0.35;
    const long = d * 0.75;
    const body = new BoxGeometry(Math.min(w, 0.11), 0.1, long);
    body.rotateX(tip);
    p.add(body, white, w / 2, h - 0.13, d - long / 2);
    const shade = new BoxGeometry(Math.min(w, 0.13), 0.012, long + 0.04);
    shade.rotateX(tip);
    p.add(shade, white, w / 2, h - 0.07, d - long / 2 + 0.01);
    const face = new BoxGeometry(Math.min(w, 0.1) - 0.01, 0.085, 0.006);
    face.rotateX(tip);
    p.add(face, dark, w / 2, h - 0.13 - (Math.sin(tip) * long) / 2, d + 0.002);
    p.post(
        m.glow('#ff2a2a', 3),
        w / 2 + 0.035,
        d - 0.02,
        0.006,
        h - 0.115,
        h - 0.105,
    );
}

/**
 * A pillar people let themselves in at: brushed steel, a lit screen, a
 * keypad and a card reader ringed in blue light.
 */
/**
 * A car's charger: a slim white pillar, its screen and a green light on its
 * face (the south, unturned), the plug hung in a holster on its side and its
 * cable coiled under it.
 */
export function evCharger(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const body = m.plain('#eef0f2', { roughness: 0.35 });
    const dark = m.plain('#16191d', { roughness: 0.3 });
    p.soft(body, 0, w, 0, h, 0, d, 0.05);
    // The screen, and the light saying it is free
    p.box(dark, 0.06, w - 0.06, h - 0.45, h - 0.18, d, d + 0.008);
    p.box(
        m.glow('#64d2ff', 1.2),
        0.08,
        w - 0.08,
        h - 0.42,
        h - 0.21,
        d + 0.008,
        d + 0.011,
    );
    p.box(
        m.glow('#2ee59d', 2.4),
        0.06,
        w - 0.06,
        h - 0.12,
        h - 0.08,
        d,
        d + 0.012,
    );
    // The plug in its holster, the cable looped down
    p.box(dark, w, w + 0.05, h - 0.75, h - 0.55, d / 2 - 0.05, d / 2 + 0.05);
    p.box(dark, w, w + 0.03, 0.25, h - 0.75, d / 2 - 0.015, d / 2 + 0.015);
    p.box(dark, w - 0.2, w + 0.03, 0.22, 0.25, d / 2 - 0.015, d / 2 + 0.015);
}

/**
 * A camera on its own pole -- reading the number plates at a gate: a steel
 * pole, an arm out over the way in (south, unturned), the camera at its end
 * with a ring of infrared lamps.
 */
export function cameraPole(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const steel = m.plain('#2a2e33', { roughness: 0.5, metalness: 0.5 });
    const white = m.plain('#f1f3f5', { roughness: 0.4 });
    const x = w / 2;
    const z = d / 2;
    p.box(steel, x - 0.05, x + 0.05, 0, h, z - 0.05, z + 0.05);
    p.box(steel, x - 0.03, x + 0.03, h - 0.12, h - 0.06, z, z + 0.7);
    p.box(white, x - 0.08, x + 0.08, h - 0.3, h - 0.12, z + 0.55, z + 0.9);
    p.box(
        m.glow('#ff3b3b', 1.2),
        x - 0.05,
        x + 0.05,
        h - 0.27,
        h - 0.15,
        z + 0.9,
        z + 0.905,
    );
}

export function accessPillar(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const steel = m.plain('#8e959c', STEEL);
    const black = m.plain('#121417', { roughness: 0.25 });
    p.soft(steel, 0, w, 0, h, 0, d, 0.03);
    // Its face panel, the screen, keys and reader on it
    p.box(black, 0.03, w - 0.03, h - 0.55, h - 0.05, d, d + 0.01);
    p.box(
        m.glow('#2f7dd8', 1.4),
        0.05,
        w - 0.05,
        h - 0.22,
        h - 0.08,
        d + 0.01,
        d + 0.014,
    );
    p.box(
        m.glow('#bfe3ff', 0.6),
        0.07,
        w - 0.07,
        h - 0.4,
        h - 0.26,
        d + 0.01,
        d + 0.014,
    );
    p.box(
        m.glow('#3ea0ff', 2.5),
        w / 2 - 0.05,
        w / 2 + 0.05,
        h - 0.52,
        h - 0.44,
        d + 0.01,
        d + 0.016,
    );
    p.box(
        black,
        w / 2 - 0.035,
        w / 2 + 0.035,
        h - 0.505,
        h - 0.455,
        d + 0.016,
        d + 0.02,
    );
    // A plinth
    p.box(
        m.plain('#3a3d42', { roughness: 0.8 }),
        -0.03,
        w + 0.03,
        0,
        0.06,
        -0.03,
        d + 0.03,
    );
}

/** A line of LED light set in the wall: a slim aluminium channel, glowing. */
export function lightLine(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#cfeaff',
) {
    p.box(m.plain('#b9bec4', STEEL), 0, w, 0, h, 0, d * 0.5);
    p.box(m.glow(colour, 2.6), 0.005, w - 0.005, 0.005, h - 0.005, d * 0.5, d);
}

/**
 * A security fence: square posts every 2.5 m or so, fine anti-climb steel
 * mesh between them, and a top rail -- dark, so it reads as a veil.
 */
export function fence(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#2a2e33',
) {
    const steel = m.plain(colour, { roughness: 0.55, metalness: 0.5 });
    const bays = Math.max(1, Math.round(w / 2.5));
    const post = 0.06;

    for (let k = 0; k <= bays; k++) {
        const x = Math.min(w - post / 2, Math.max(post / 2, (w * k) / bays));
        p.box(
            steel,
            x - post / 2,
            x + post / 2,
            0,
            h,
            d / 2 - post / 2,
            d / 2 + post / 2,
        );
    }

    p.box(steel, 0, w, h - 0.05, h, d / 2 - 0.02, d / 2 + 0.02);
    p.box(steel, 0, w, 0.05, 0.09, d / 2 - 0.02, d / 2 + 0.02);
    p.add(
        new PlaneGeometry(w, h - 0.1),
        m.fenceMesh(colour),
        w / 2,
        h / 2,
        d / 2,
    );
}

/**
 * A swing gate: a post at each side and two leaves of steel bars meeting in
 * the middle, shown shut.
 */
export function swingGate(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#2a2e33',
) {
    const steel = m.plain(colour, { roughness: 0.55, metalness: 0.5 });
    const z = d / 2;
    const post = 0.1;
    p.box(steel, 0, post, 0, h + 0.1, z - post / 2, z + post / 2);
    p.box(steel, w - post, w, 0, h + 0.1, z - post / 2, z + post / 2);

    for (const [from, to] of [
        [post + 0.02, w / 2 - 0.01],
        [w / 2 + 0.01, w - post - 0.02],
    ]) {
        p.box(steel, from, to, 0.08, 0.14, z - 0.025, z + 0.025);
        p.box(steel, from, to, h - 0.06, h, z - 0.025, z + 0.025);
        p.box(steel, from, from + 0.05, 0.08, h, z - 0.025, z + 0.025);
        p.box(steel, to - 0.05, to, 0.08, h, z - 0.025, z + 0.025);

        for (let x = from + 0.14; x < to - 0.08; x += 0.12) {
            p.box(
                steel,
                x - 0.012,
                x + 0.012,
                0.14,
                h - 0.06,
                z - 0.012,
                z + 0.012,
            );
        }
    }
}

/**
 * A sliding gate, motorised: a frame of steel bars that runs on rollers,
 * its motor in a box at the end it closes from, a beacon on a post there.
 */
export function slidingGate(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#2a2e33',
) {
    const steel = m.plain(colour, { roughness: 0.55, metalness: 0.5 });
    const z = d / 2;
    const frame = w - 0.5;
    p.box(steel, 0, frame, 0.1, 0.2, z - 0.04, z + 0.04);
    p.box(steel, 0, frame, h - 0.08, h, z - 0.04, z + 0.04);

    for (let x = 0.04; x < frame; x += 0.12) {
        p.box(steel, x - 0.015, x + 0.015, 0.2, h - 0.08, z - 0.015, z + 0.015);
    }

    // A brace across, as a cantilever gate has
    const slant = Math.hypot(frame, h - 0.3);
    const brace = new BoxGeometry(slant, 0.05, 0.03);
    brace.rotateZ(Math.atan2(h - 0.3, frame));
    p.add(brace, steel, frame / 2, h / 2, z);
    // The motor and its beacon
    const motor = m.plain('#d7dadd', { roughness: 0.4 });
    p.soft(motor, w - 0.4, w - 0.05, 0, 0.45, z - 0.15, z + 0.15, 0.03);
    p.box(steel, w - 0.25, w - 0.19, 0, 1.4, z - 0.03, z + 0.03);
    p.post(m.glow('#ffa31a', 2), w - 0.22, z, 0.05, 1.4, 1.52, 0.04, 16);
}
