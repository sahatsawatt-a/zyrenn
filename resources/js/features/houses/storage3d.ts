// What a self-storage business keeps and shows inside (#140): a lit wall of
// the packing things it sells (flat boxes, tape, padlocks, bubble wrap), steel
// racking of cartons in its stock room, speed gates people badge through to
// the units, and a kiosk to check in at.
//
// Each draws into Parts in the piece's own box: x across its width, y up from
// its foot, z from its back (0, against the wall) to its front (d).
import { BoxGeometry, CylinderGeometry } from 'three';
import type { Parts } from './furniture3d';
import type { HouseMaterials } from './materials';

type Size = { w: number; d: number; h: number };

const STEEL = { roughness: 0.35, metalness: 0.7 };
const KRAFT = ['#b88a5a', '#c49766', '#a87c4f'];

/** The same small numbers for the same place, so a shelf doesn't shimmer between builds. */
const hash = (a: number, b: number) => {
    const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;

    return x - Math.floor(x);
};

/**
 * A shop's wall of packing things: a white back under a lit header in the
 * brand's blue, shelves each with a strip of light under its edge, and on
 * them flat-packed boxes, rolls of tape, padlocks, bubble wrap and made-up
 * boxes, a kind to a shelf.
 */
export function retailShelf(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const white = m.plain('#f3f4f5', { roughness: 0.5 });
    const dark = m.plain('#2b2f35', STEEL);
    const led = m.glow('#ffffff', 1.4);
    p.box(white, 0, w, 0, h, 0, 0.03);
    p.box(dark, 0, 0.04, 0, h, 0, d);
    p.box(dark, w - 0.04, w, 0, h, 0, d);
    p.box(dark, 0.04, w - 0.04, 0, 0.12, 0.03, d);
    // The header, lit
    p.box(
        m.glow('#1f6bff', 0.7),
        0.04,
        w - 0.04,
        h - 0.22,
        h - 0.04,
        0.03,
        0.06,
    );
    p.box(
        m.glow('#2fd0ff', 2),
        0.04,
        w - 0.04,
        h - 0.25,
        h - 0.235,
        0.03,
        0.07,
    );

    const levels: number[] = [];

    for (let y = 0.12; y < h - 0.6; y += 0.4) {
        levels.push(y);
    }

    const kraft = KRAFT.map((c) => m.plain(c, { roughness: 0.85 }));
    const tape = m.plain('#c9a46b', { roughness: 0.4 });
    const brass = m.plain('#c9a227', { roughness: 0.3, metalness: 0.8 });
    const shackle = m.plain('#c0c4c8', STEEL);
    const wrap = m.plain('#e6eef1', { roughness: 0.2 });
    const inner = 0.06;
    const deep = d - 0.04;

    levels.forEach((y, level) => {
        p.box(white, 0.04, w - 0.04, y, y + 0.02, 0.03, d);
        p.box(led, 0.06, w - 0.06, y - 0.006, y, d - 0.03, d - 0.015);
        const top = y + 0.02;
        const kind = level % 5;

        if (kind === 0) {
            // Flat-packed boxes standing in a row
            for (let x = inner; x < w - inner - 0.03; x += 0.035) {
                const tall = 0.3 + hash(x, level) * 0.04;
                p.box(
                    kraft[Math.floor(hash(level, x) * 3)],
                    x,
                    x + 0.028,
                    top,
                    top + tall,
                    0.05,
                    deep,
                );
            }
        } else if (kind === 1) {
            // Rolls of tape, two deep
            for (let x = inner + 0.06; x < w - inner - 0.05; x += 0.13) {
                for (const z of [0.12, deep - 0.08]) {
                    p.post(
                        tape,
                        x,
                        Math.min(z, deep - 0.06),
                        0.05,
                        top,
                        top + 0.05,
                        0.05,
                        16,
                    );
                }
            }
        } else if (kind === 2) {
            // Padlocks on their cards, in rows
            for (let x = inner + 0.04; x < w - inner - 0.04; x += 0.1) {
                p.box(
                    m.plain('#1f6bff', { roughness: 0.6 }),
                    x - 0.035,
                    x + 0.035,
                    top,
                    top + 0.16,
                    deep - 0.03,
                    deep - 0.02,
                );
                p.box(
                    brass,
                    x - 0.025,
                    x + 0.025,
                    top + 0.03,
                    top + 0.08,
                    deep - 0.02,
                    deep,
                );
                const ring = new BoxGeometry(0.035, 0.035, 0.008);
                p.add(ring, shackle, x, top + 0.1, deep - 0.01);
            }
        } else if (kind === 3) {
            // Rolls of bubble wrap lying along the shelf
            for (let x = inner; x + 0.5 < w - inner; x += 0.52) {
                const roll = new CylinderGeometry(0.12, 0.12, 0.48, 18);
                p.add(roll, wrap, x + 0.25, top + 0.12, d / 2, {
                    z: Math.PI / 2,
                });
            }
        } else {
            // Made-up boxes of three sizes
            let x = inner;
            let k = 0;

            while (x < w - inner - 0.2) {
                const size = [0.22, 0.3, 0.26][k % 3];
                p.box(
                    kraft[k % 3],
                    x,
                    x + size,
                    top,
                    top + size,
                    (d - size) / 2,
                    (d + size) / 2,
                );
                p.box(
                    m.plain('#f4f4f2'),
                    x + size * 0.3,
                    x + size * 0.7,
                    top + size * 0.55,
                    top + size * 0.75,
                    (d + size) / 2,
                    (d + size) / 2 + 0.002,
                );
                x += size + 0.03;
                k++;
            }
        }
    });
}

/**
 * Boltless steel racking: grey uprights, orange beams, chipboard decks, and
 * cartons on them -- some sealed and labelled, some stacked two high.
 */
export function stockRack(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const upright = m.plain('#5b6470', STEEL);
    const beam = m.plain('#e06b1f', { roughness: 0.5, metalness: 0.4 });
    const deck = m.plain('#cdb38a', { roughness: 0.9 });
    const kraft = KRAFT.map((c) => m.plain(c, { roughness: 0.85 }));
    const label = m.plain('#f4f4f2');
    const post = 0.05;
    const bays = Math.max(1, Math.round(w / 1.2));

    for (let k = 0; k <= bays; k++) {
        const x = Math.min(w - post, Math.max(0, (w * k) / bays - post / 2));

        for (const z of [0, d - post]) {
            p.box(upright, x, x + post, 0, h, z, z + post);
        }
    }

    const levels = Math.max(2, Math.round(h / 0.5));

    for (let l = 0; l < levels; l++) {
        const y = 0.1 + ((h - 0.2) * l) / (levels - 1);
        p.box(beam, 0, w, y - 0.06, y, 0, 0.03);
        p.box(beam, 0, w, y - 0.06, y, d - 0.03, d);
        p.box(deck, 0.02, w - 0.02, y, y + 0.018, 0.02, d - 0.02);

        if (l === levels - 1) {
            continue;
        }

        const room = (h - 0.2) / (levels - 1) - 0.08;
        let x = 0.06;
        let k = 0;

        while (x < w - 0.3) {
            const wide = 0.3 + hash(l, k) * 0.25;
            const tall = Math.min(room, 0.2 + hash(k, l) * 0.22);
            const deepBox = Math.min(d - 0.08, 0.35 + hash(k + 3, l) * 0.2);
            const z0 = 0.04;
            const top = y + 0.018;
            p.box(
                kraft[(k + l) % 3],
                x,
                Math.min(x + wide, w - 0.06),
                top,
                top + tall,
                z0,
                z0 + deepBox,
            );
            p.box(
                label,
                x + 0.04,
                x + 0.16,
                top + tall * 0.4,
                top + tall * 0.75,
                z0 + deepBox,
                z0 + deepBox + 0.002,
            );

            if (tall * 2 + 0.02 < room && hash(k, l + 7) > 0.5) {
                p.box(
                    kraft[(k + l + 1) % 3],
                    x + 0.02,
                    Math.min(x + wide - 0.02, w - 0.08),
                    top + tall,
                    top + tall * 2,
                    z0,
                    z0 + deepBox - 0.03,
                );
            }

            x += wide + 0.04;
            k++;
        }
    }
}

/**
 * Speed gates across a way in: brushed-steel cabinets with a strip of light
 * along their dark glass tops, tall glass wings meeting across each lane, and
 * a green arrow at each cabinet's ends. As many lanes as fit at about a metre.
 */
export function speedGate(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const steel = m.plain('#aab1b8', STEEL);
    const top = m.plain('#14171b', { roughness: 0.15 });
    const glass = m.glass();
    const cabinet = 0.2;
    const lanes = Math.max(1, Math.floor((w - cabinet) / (1.0 + cabinet)));
    const lane = (w - (lanes + 1) * cabinet) / lanes;

    for (let k = 0; k <= lanes; k++) {
        const x0 = k * (lane + cabinet);
        p.soft(steel, x0, x0 + cabinet, 0, h - 0.02, 0, d, 0.02);
        p.box(top, x0, x0 + cabinet, h - 0.02, h, 0, d);
        p.box(
            m.glow('#2fd0ff', 2.2),
            x0 + 0.02,
            x0 + cabinet - 0.02,
            h,
            h + 0.004,
            0.06,
            d - 0.06,
        );

        for (const z of [-0.002, d + 0.002]) {
            p.box(
                m.glow('#2bd46a', 2),
                x0 + 0.06,
                x0 + cabinet - 0.06,
                h - 0.2,
                h - 0.12,
                Math.min(z, z + 0.004),
                Math.max(z, z + 0.004),
            );
        }

        // Its wings out into the lanes either side, closed
        for (const side of [-1, 1]) {
            if ((k === 0 && side < 0) || (k === lanes && side > 0)) {
                continue;
            }

            const from = side > 0 ? x0 + cabinet : x0;
            const to = from + side * (lane / 2 - 0.01);
            p.box(
                glass,
                Math.min(from, to),
                Math.max(from, to),
                0.35,
                Math.max(h + 0.6, 1.6),
                d / 2 - 0.006,
                d / 2 + 0.006,
            );
        }
    }
}

/**
 * A kiosk to check in, pay and get a PIN at: a slim white totem, a tall
 * screen lit blue on its face, a card reader under it, a line of light up
 * its side.
 */
export function kiosk(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const body = m.plain('#f2f3f5', { roughness: 0.35 });
    const black = m.plain('#101215', { roughness: 0.15 });
    p.soft(body, 0, w, 0, h, 0, d, 0.05);
    p.box(black, 0.04, w - 0.04, h - 0.85, h - 0.08, d, d + 0.01);
    p.box(
        m.glow('#3e8bff', 0.9),
        0.06,
        w - 0.06,
        h - 0.83,
        h - 0.1,
        d + 0.01,
        d + 0.013,
    );
    p.box(
        m.glow('#e9f4ff', 0.8),
        0.1,
        w - 0.1,
        h - 0.6,
        h - 0.5,
        d + 0.013,
        d + 0.015,
    );
    p.box(black, w / 2 - 0.08, w / 2 + 0.08, h - 1.12, h - 0.98, d, d + 0.04);
    p.box(
        m.glow('#2fd0ff', 2.5),
        w / 2 - 0.06,
        w / 2 + 0.06,
        h - 1.0,
        h - 0.99,
        d + 0.04,
        d + 0.042,
    );
    p.box(
        m.glow('#2fd0ff', 2.2),
        w - 0.004,
        w + 0.002,
        0.1,
        h - 0.1,
        d / 2 - 0.01,
        d / 2 + 0.01,
    );
}

/**
 * A rack on wheels, to sell for a unit: four chrome posts, wire shelves of
 * close bars on a rim, a castor under each post, and a blue price card
 * clipped to its top shelf.
 */
export function mobileRack(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const chrome = m.plain('#c9cdd2', { roughness: 0.2, metalness: 0.9 });
    const rubber = m.plain('#2a2c30', { roughness: 0.8 });
    const wheel = 0.05;
    const foot = wheel * 2 + 0.03;
    const r = 0.013;

    for (const x of [r, w - r]) {
        for (const z of [r, d - r]) {
            p.post(chrome, x, z, r, foot, h, r, 10);
            // A castor: its fork and wheel
            p.box(
                chrome,
                x - 0.015,
                x + 0.015,
                wheel,
                foot,
                z - 0.02,
                z + 0.02,
            );
            p.add(
                new CylinderGeometry(wheel, wheel, 0.025, 14),
                rubber,
                x,
                wheel,
                z,
                { z: Math.PI / 2 },
            );
        }
    }

    const shelves = Math.max(2, Math.round((h - foot) / 0.4));

    for (let k = 0; k < shelves; k++) {
        const y = foot + 0.04 + ((h - foot - 0.08) * k) / (shelves - 1);
        p.box(chrome, 0, w, y - 0.012, y, 0, 0.012);
        p.box(chrome, 0, w, y - 0.012, y, d - 0.012, d);
        p.box(chrome, 0, 0.012, y - 0.012, y, 0, d);
        p.box(chrome, w - 0.012, w, y - 0.012, y, 0, d);

        for (let x = 0.04; x < w - 0.02; x += 0.045) {
            p.box(chrome, x - 0.003, x + 0.003, y - 0.006, y, 0.012, d - 0.012);
        }
    }

    const top = foot + 0.04 + (h - foot - 0.08);
    p.box(
        m.plain('#1f6bff', { roughness: 0.5 }),
        w / 2 - 0.07,
        w / 2 + 0.07,
        top - 0.12,
        top - 0.02,
        d + 0.002,
        d + 0.006,
    );
    p.box(
        m.plain('#f4f6f8'),
        w / 2 - 0.05,
        w / 2 + 0.05,
        top - 0.1,
        top - 0.06,
        d + 0.006,
        d + 0.008,
    );
}

/**
 * A stack of moving boxes as someone left them: layers of cartons of mixed
 * sizes to the stack's height, tape along each top, a label on each front,
 * the top layer not quite full.
 */
export function cartonStack(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const kraft = KRAFT.map((c) => m.plain(c, { roughness: 0.85 }));
    const tape = m.plain('#d8c08c', { roughness: 0.35 });
    const label = m.plain('#f4f4f2');
    let y = 0;
    let layer = 0;

    while (y < h - 0.15) {
        const tall = Math.min(h - y, 0.3 + hash(layer, 1) * 0.15);
        const rows = d > 0.75 ? 2 : 1;
        const last = y + tall >= h - 0.15;

        for (let row = 0; row < rows; row++) {
            const z0 = (d * row) / rows;
            const z1 = (d * (row + 1)) / rows - 0.01;
            let x = 0;
            let k = 0;

            while (x < w - 0.2) {
                const wide = Math.min(
                    w - x,
                    0.35 + hash(layer + row * 7, k) * 0.25,
                );

                // The top layer leaves gaps
                if (!(last && hash(k, layer + row) > 0.65)) {
                    const sag = hash(k + 5, layer) * 0.03;
                    const top = y + tall - sag;
                    p.box(
                        kraft[(k + layer + row) % 3],
                        x + 0.005,
                        x + wide - 0.005,
                        y,
                        top,
                        z0 + 0.005,
                        z1,
                    );
                    p.box(
                        tape,
                        x + wide / 2 - 0.025,
                        x + wide / 2 + 0.025,
                        top,
                        top + 0.002,
                        z0 + 0.005,
                        z1,
                    );

                    if (row === rows - 1) {
                        p.box(
                            label,
                            x + 0.05,
                            x + Math.min(0.2, wide - 0.05),
                            y + tall * 0.45,
                            y + tall * 0.75,
                            z1,
                            z1 + 0.002,
                        );
                    }
                }

                x += wide;
                k++;
            }
        }

        y += tall;
        layer++;
    }
}
