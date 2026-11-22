// Office furniture as an office has it (#140): a task chair on a five-star
// base with its mesh back and arms, desks on black steel frames with a white
// top, a workstation with its screen and keyboard and drawers, a meeting
// table on two trestles, a credenza, a whiteboard and a screen on the wall,
// a visitor's chair on steel legs, a tall plant in a dark pot. Plain, matte,
// in greys, white and black with a little oak: nothing toy-like.
//
// Each draws into Parts in the piece's own box: x across its width, y up
// from the floor, z from its back (0) to its front (d).
import {
    BoxGeometry,
    CylinderGeometry,
    PlaneGeometry,
    SphereGeometry,
} from 'three';
import type { Parts } from './furniture3d';
import type { HouseMaterials } from './materials';

type Size = { w: number; d: number; h: number };

const STEEL = { roughness: 0.35, metalness: 0.6 };
const BLACK_STEEL = '#1f2124';
const FABRIC = '#33363b';

/** A task chair: five-star base on castors, gas lift, seat, mesh back, arms. */
export function taskChair(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = FABRIC,
) {
    const base = m.plain('#2a2c30', { roughness: 0.45, metalness: 0.3 });
    const chrome = m.plain('#b9bcc0', { roughness: 0.2, metalness: 0.9 });
    const fabric = m.plain(colour, { roughness: 0.92 });
    const mesh = m.plain('#2b2e33', { roughness: 0.8 });
    const cx = w / 2;
    const cz = d / 2;
    const reach = Math.min(w, d) / 2 - 0.04;

    // Five spokes, a castor under each end
    for (let k = 0; k < 5; k++) {
        const a = (k * 2 * Math.PI) / 5 + Math.PI / 2;
        const [x, z] = [Math.cos(a), Math.sin(a)];
        p.add(
            new BoxGeometry(reach, 0.028, 0.04),
            base,
            cx + (x * reach) / 2,
            0.075,
            cz + (z * reach) / 2,
            { y: -a },
        );
        p.add(
            new SphereGeometry(0.028, 10, 8),
            base,
            cx + x * reach,
            0.03,
            cz + z * reach,
        );
    }

    p.post(base, cx, cz, 0.05, 0.06, 0.1, 0.035);
    p.post(chrome, cx, cz, 0.018, 0.1, 0.4);
    p.box(base, cx - 0.12, cx + 0.12, 0.4, 0.43, cz - 0.12, cz + 0.12);
    // Seat, its front edge a little rolled
    p.soft(fabric, w * 0.1, w * 0.9, 0.43, 0.5, d * 0.16, d * 0.94, 0.025);
    // The back: a frame round a mesh, on a spine from under the seat
    const backZ = d * 0.1;
    p.box(base, cx - 0.03, cx + 0.03, 0.42, 0.62, backZ - 0.02, backZ + 0.03);
    p.soft(
        base,
        w * 0.17,
        w * 0.83,
        0.56,
        h,
        backZ - 0.015,
        backZ + 0.015,
        0.012,
    );
    p.box(
        mesh,
        w * 0.19,
        w * 0.81,
        0.58,
        h - 0.02,
        backZ + 0.015,
        backZ + 0.02,
    );
    // Arms: a post each side, a pad on it
    for (const x of [w * 0.12, w * 0.88]) {
        p.box(base, x - 0.015, x + 0.015, 0.47, 0.67, cz - 0.03, cz + 0.02);
        p.soft(
            base,
            x - 0.035,
            x + 0.035,
            0.66,
            0.69,
            cz - 0.13,
            cz + 0.11,
            0.01,
        );
    }
}

/**
 * A visitor's or meeting chair: steel sled legs, upholstered seat and back.
 * Drawn in its own box, or (`at`) round a table: its box's corner at ox, oz,
 * turned to face -z when `flip`.
 */
export function sideChair(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = FABRIC,
    at: { ox: number; oz: number; flip: boolean } = {
        ox: 0,
        oz: 0,
        flip: false,
    },
) {
    const steel = m.plain(BLACK_STEEL, STEEL);
    const fabric = m.plain(colour, { roughness: 0.9 });
    const z = (z0: number, z1: number): [number, number] =>
        at.flip ? [at.oz + d - z1, at.oz + d - z0] : [at.oz + z0, at.oz + z1];
    const box = (
        material: typeof steel,
        x0: number,
        x1: number,
        y0: number,
        y1: number,
        z0: number,
        z1: number,
    ) => p.box(material, at.ox + x0, at.ox + x1, y0, y1, ...z(z0, z1));
    const soft = (
        material: typeof steel,
        x0: number,
        x1: number,
        y0: number,
        y1: number,
        z0: number,
        z1: number,
    ) => p.soft(material, at.ox + x0, at.ox + x1, y0, y1, ...z(z0, z1), 0.02);

    // Two sleds: a runner on the floor, up at front and back
    for (const x of [0.04, w - 0.04]) {
        box(steel, x - 0.009, x + 0.009, 0, 0.018, 0.05, d - 0.03);
        box(steel, x - 0.009, x + 0.009, 0, 0.44, d - 0.05, d - 0.032);
        box(steel, x - 0.009, x + 0.009, 0, h - 0.05, 0.05, 0.068);
    }

    box(steel, 0.04, w - 0.04, 0.42, 0.438, 0.06, d - 0.05);
    soft(fabric, 0.02, w - 0.02, 0.438, 0.49, 0.05, d - 0.02);
    soft(fabric, 0.03, w - 0.03, 0.55, h, 0.035, 0.085);
}

/** A desk on a black steel frame: a white top, legs in loops, a modesty panel. */
export function deskFrame(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    top = '#efeeea',
) {
    const steel = m.plain(BLACK_STEEL, STEEL);
    const board = m.plain(top, { roughness: 0.45 });
    const t = 0.025;
    p.soft(board, 0, w, h - t, h, 0, d, 0.004);

    // A loop of square tube at each end: two uprights, a foot, a rail under the top
    for (const x of [0.06, w - 0.06]) {
        p.box(steel, x - 0.025, x + 0.025, 0, 0.03, 0.04, d - 0.04);
        p.box(steel, x - 0.025, x + 0.025, h - t - 0.04, h - t, 0.06, d - 0.06);

        for (const z of [0.06, d - 0.06]) {
            p.box(
                steel,
                x - 0.025,
                x + 0.025,
                0.03,
                h - t,
                z - 0.025,
                z + 0.025,
            );
        }
    }

    p.box(
        steel,
        0.06,
        w - 0.06,
        h - t - 0.06,
        h - t - 0.03,
        d * 0.45,
        d * 0.45 + 0.03,
    );
    // A panel along its back, hiding knees and cables
    p.box(
        m.plain('#c9cbcd', { roughness: 0.7 }),
        0.09,
        w - 0.09,
        0.3,
        h - t - 0.06,
        0.03,
        0.045,
    );
}

/** A workstation: a desk with its screen, keyboard and mouse, and drawers under. */
export function workstation(
    p: Parts,
    size: Size,
    m: HouseMaterials,
    top = '#efeeea',
) {
    const { w, d, h } = size;
    deskFrame(p, size, m, top);
    const black = m.plain('#16171a', { roughness: 0.4, metalness: 0.2 });
    const glass = m.plain('#1d2733', { roughness: 0.1, metalness: 0.3 });
    const keys = m.plain('#2a2c30', { roughness: 0.6 });
    const cx = w / 2;
    // The screen: 24", on an arm from a round foot
    const sw = Math.min(0.56, w * 0.42);
    const sh = sw * 0.58;
    const sz = Math.min(0.22, d * 0.3);
    p.add(new CylinderGeometry(0.1, 0.1, 0.012, 24), black, cx, h + 0.006, sz);
    p.box(black, cx - 0.02, cx + 0.02, h, h + 0.2, sz - 0.015, sz + 0.005);
    p.box(
        black,
        cx - sw / 2,
        cx + sw / 2,
        h + 0.12,
        h + 0.12 + sh,
        sz + 0.005,
        sz + 0.028,
    );
    p.box(
        glass,
        cx - sw / 2 + 0.01,
        cx + sw / 2 - 0.01,
        h + 0.135,
        h + 0.11 + sh,
        sz + 0.028,
        sz + 0.03,
    );
    // Keyboard and mouse, towards whoever sits
    p.box(keys, cx - 0.22, cx + 0.22, h, h + 0.018, d * 0.58, d * 0.58 + 0.14);
    p.soft(
        keys,
        cx + 0.3,
        cx + 0.36,
        h,
        h + 0.025,
        d * 0.6,
        d * 0.6 + 0.1,
        0.01,
    );
    // A pedestal of three drawers under its right
    const grey = m.plain('#d3d5d8', { roughness: 0.55 });
    const line = m.plain('#9da1a6', { roughness: 0.6 });
    const pw = 0.42;
    const px = w - 0.1 - pw;
    p.box(grey, px, px + pw, 0.04, 0.6, d * 0.2, d - 0.05);

    for (const y of [0.25, 0.42]) {
        p.box(
            line,
            px + 0.01,
            px + pw - 0.01,
            y,
            y + 0.006,
            d - 0.05,
            d - 0.047,
        );
    }

    p.post(black, px + 0.06, d * 0.25, 0.015, 0, 0.04);
    p.post(black, px + pw - 0.06, d * 0.25, 0.015, 0, 0.04);
    p.post(black, px + 0.06, d - 0.1, 0.015, 0, 0.04);
    p.post(black, px + pw - 0.06, d - 0.1, 0.015, 0, 0.04);
}

/** A meeting table: a long top on two steel trestles, a cable box in its middle. */
export function meetingTable(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    top = '#efeeea',
) {
    const steel = m.plain(BLACK_STEEL, STEEL);
    const board = m.plain(top, { roughness: 0.4 });
    p.soft(board, 0, w, h - 0.03, h, 0, d, 0.01);

    for (const x of [w * 0.18, w * 0.82]) {
        p.box(steel, x - 0.04, x + 0.04, 0, 0.03, 0.08, d - 0.08);
        p.box(steel, x - 0.04, x + 0.04, h - 0.06, h - 0.03, 0.12, d - 0.12);
        p.box(
            steel,
            x - 0.035,
            x + 0.035,
            0.03,
            h - 0.06,
            d / 2 - 0.05,
            d / 2 + 0.05,
        );
    }

    p.box(
        steel,
        w * 0.18,
        w * 0.82,
        h - 0.09,
        h - 0.06,
        d / 2 - 0.02,
        d / 2 + 0.02,
    );
    p.box(
        m.plain('#26282b', { roughness: 0.5 }),
        w / 2 - 0.12,
        w / 2 + 0.12,
        h,
        h + 0.004,
        d / 2 - 0.05,
        d / 2 + 0.05,
    );
}

/** A credenza: a low cabinet of four doors, a dark oak top, on a plinth. */
export function credenza(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#e6e7e8',
) {
    const body = m.plain(colour, { roughness: 0.5 });
    const top = m.plain('#5a4636', { roughness: 0.5 });
    const gap = m.plain('#8e9297', { roughness: 0.6 });
    const pull = m.plain('#2a2c30', STEEL);
    p.box(
        m.plain('#2a2c30', { roughness: 0.6 }),
        0.03,
        w - 0.03,
        0,
        0.06,
        0.02,
        d - 0.04,
    );
    p.box(body, 0, w, 0.06, h - 0.025, 0, d);
    p.box(top, -0.005, w + 0.005, h - 0.025, h, -0.005, d + 0.01);
    const doors = Math.max(2, Math.round(w / 0.4));

    for (let k = 1; k < doors; k++) {
        const x = (w * k) / doors;
        p.box(gap, x - 0.002, x + 0.002, 0.07, h - 0.035, d, d + 0.002);
    }

    for (let k = 0; k < doors; k++) {
        const x = (w * (k + (k % 2 ? 0.12 : 0.88))) / doors;
        p.box(
            pull,
            x - 0.006,
            x + 0.006,
            h - 0.2,
            h - 0.08,
            d + 0.002,
            d + 0.012,
        );
    }
}

/** A whiteboard on the wall: white enamel in an aluminium frame, a tray along its foot. */
export function whiteboard(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const alu = m.plain('#b7bbc0', { roughness: 0.35, metalness: 0.7 });
    const white = m.plain('#fbfbf9', { roughness: 0.15 });
    p.box(alu, 0, w, 0, h, 0, Math.min(d, 0.025));
    p.box(
        white,
        0.02,
        w - 0.02,
        0.02,
        h - 0.02,
        0.0,
        Math.min(d, 0.025) + 0.002,
    );
    p.box(alu, w * 0.1, w * 0.9, 0.0, 0.025, 0, 0.07);
}

/** A screen hung on the wall: a thin black panel, its glass dark. */
export function wallScreen(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const black = m.plain('#121315', { roughness: 0.35, metalness: 0.2 });
    const glass = m.plain('#1a2230', { roughness: 0.08, metalness: 0.3 });
    const t = Math.min(d, 0.05);
    p.box(black, 0, w, 0, h, 0.01, t);
    p.box(glass, 0.012, w - 0.012, 0.012, h - 0.012, t, t + 0.002);
}

/**
 * A tall plant in a dark pot: a cylinder of matt charcoal, and blades of
 * leaf up out of it, as a snake plant has -- no blobs.
 */
export function tallPlant(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#3f6b3a',
) {
    const pot = m.plain('#34363a', { roughness: 0.85 });
    const soil = m.plain('#3b3128', { roughness: 1 });
    const leaf = m.plain(colour, { roughness: 0.65 });
    const edge = m.plain('#2c4f30', { roughness: 0.65 });
    const r = Math.min(w, d) * 0.4;
    const potH = Math.min(h * 0.38, 0.5);
    const cx = w / 2;
    const cz = d / 2;
    p.post(pot, cx, cz, r * 0.86, 0, potH, r, 28);
    p.add(
        new CylinderGeometry(r * 0.94, r * 0.94, 0.01, 28),
        soil,
        cx,
        potH - 0.02,
        cz,
    );
    const blades = 26;

    for (let k = 0; k < blades; k++) {
        const a = k * 2.399963;
        const spread = 0.35 + ((k * 7) % 5) * 0.12;
        const tall = (h - potH) * (0.55 + ((k * 11) % 7) * 0.065);
        const lean = 0.05 + ((k * 3) % 5) * 0.045;
        const bx = cx + Math.cos(a) * r * spread * 0.6;
        const bz = cz + Math.sin(a) * r * spread * 0.6;
        const width = 0.032 + ((k * 5) % 3) * 0.008;
        const blade = new BoxGeometry(width, tall, 0.006);
        blade.translate(0, tall / 2, 0);
        blade.rotateX(-lean);
        blade.rotateY(-a + Math.PI / 2);
        p.add(blade, k % 3 ? leaf : edge, bx, potH - 0.02, bz);
    }
}

/**
 * A reception counter: a charcoal front people lean on, an oak band low
 * along it, a white top over it and a work top behind at desk height.
 */
export function receptionDesk(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#2f3338',
) {
    const front = m.plain(colour, { roughness: 0.55 });
    const top = m.plain('#f3f2ee', { roughness: 0.25 });
    const oak = m.plain('#a8865e', { roughness: 0.5 });
    const plinth = m.plain('#1c1d20', { roughness: 0.6 });
    p.box(plinth, 0.03, w - 0.03, 0, 0.08, d - 0.12, d - 0.08);
    p.box(front, 0, w, 0.08, h - 0.04, d - 0.08, d - 0.02);
    p.box(oak, 0, w, 0.16, 0.26, d - 0.02, d - 0.012);
    p.box(top, -0.01, w + 0.01, h - 0.04, h, d - 0.32, d + 0.03);
    p.box(top, 0.03, w - 0.03, 0.72, 0.75, 0.02, d - 0.08);
    p.box(front, 0, 0.04, 0, 0.72, 0.02, d - 0.08);
    p.box(front, w - 0.04, w, 0, 0.72, 0.02, d - 0.08);
}

/** A security desk: a dark top on a steel frame, the cameras' screens in two rows on a panel behind. */
export function monitorDesk(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#3a3d42',
) {
    deskFrame(p, { w, d, h: 0.75 }, m, colour);
    const panel = m.plain('#1d1f22', { roughness: 0.5 });
    const tones = ['#1b2733', '#22303c', '#18222c', '#26333f'].map((c) =>
        m.plain(c, { roughness: 0.12, metalness: 0.25 }),
    );
    p.box(panel, 0.04, w - 0.04, 0.75, h, 0.0, 0.035);
    const across = Math.max(2, Math.round(w / 0.62));
    const sw = (w - 0.12) / across;
    let k = 0;

    for (let i = 0; i < across; i++) {
        for (const [y1, y2] of [
            [0.92, 1.3],
            [1.34, 1.72],
        ]) {
            if (y2 <= h - 0.03) {
                p.box(
                    tones[k++ % tones.length],
                    0.06 + i * sw + 0.01,
                    0.06 + (i + 1) * sw - 0.01,
                    y1,
                    y2,
                    0.035,
                    0.05,
                );
            }
        }
    }
}

/**
 * An executive's chair: the task chair's base and arms, a high back and
 * seat padded in leather, a headrest's roll at its top.
 */
export function executiveChair(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour = '#26221f',
) {
    const base = m.plain('#2a2c30', { roughness: 0.4, metalness: 0.4 });
    const chrome = m.plain('#b9bcc0', { roughness: 0.2, metalness: 0.9 });
    const leather = m.plain(colour, { roughness: 0.45 });
    const cx = w / 2;
    const cz = d / 2;
    const reach = Math.min(w, d) / 2 - 0.04;

    for (let k = 0; k < 5; k++) {
        const a = (k * 2 * Math.PI) / 5 + Math.PI / 2;
        const [x, z] = [Math.cos(a), Math.sin(a)];
        p.add(
            new BoxGeometry(reach, 0.03, 0.045),
            chrome,
            cx + (x * reach) / 2,
            0.075,
            cz + (z * reach) / 2,
            { y: -a },
        );
        p.add(
            new SphereGeometry(0.03, 10, 8),
            base,
            cx + x * reach,
            0.03,
            cz + z * reach,
        );
    }

    p.post(chrome, cx, cz, 0.02, 0.09, 0.42);
    p.box(base, cx - 0.14, cx + 0.14, 0.4, 0.43, cz - 0.14, cz + 0.14);
    p.soft(leather, w * 0.08, w * 0.92, 0.43, 0.54, d * 0.14, d * 0.95, 0.04);
    const backZ = d * 0.08;
    p.soft(
        leather,
        w * 0.12,
        w * 0.88,
        0.5,
        h - 0.08,
        backZ - 0.04,
        backZ + 0.08,
        0.05,
    );
    p.soft(
        leather,
        w * 0.18,
        w * 0.82,
        h - 0.16,
        h,
        backZ - 0.02,
        backZ + 0.1,
        0.06,
    );

    for (const x of [w * 0.07, w * 0.93]) {
        p.box(chrome, x - 0.012, x + 0.012, 0.5, 0.66, cz - 0.1, cz - 0.07);
        p.box(chrome, x - 0.012, x + 0.012, 0.5, 0.66, cz + 0.12, cz + 0.15);
        p.soft(
            leather,
            x - 0.04,
            x + 0.04,
            0.65,
            0.7,
            cz - 0.16,
            cz + 0.18,
            0.015,
        );
    }
}

/** A floor lamp: a round black foot, a slim stem, a linen drum shade lit within. */
export function floorLamp(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const black = m.plain('#1d1e21', { roughness: 0.4, metalness: 0.5 });
    const linen = m.plain('#efe8dc', { roughness: 0.9 });
    const r = Math.min(w, d) / 2;
    const cx = w / 2;
    const cz = d / 2;
    p.add(
        new CylinderGeometry(r * 0.6, r * 0.65, 0.025, 32),
        black,
        cx,
        0.0125,
        cz,
    );
    p.post(black, cx, cz, 0.012, 0.025, h - 0.3);
    p.add(
        new CylinderGeometry(r * 0.95, r, 0.32, 32, 1, true),
        linen,
        cx,
        h - 0.16,
        cz,
    );
    p.add(
        new CylinderGeometry(r * 0.85, r * 0.85, 0.01, 24),
        m.lamp(),
        cx,
        h - 0.3,
        cz,
    );
}

/** A framed picture on the wall: a thin black frame, a white mount, the work. */
export function artwork(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    seed: string,
) {
    const frame = m.plain('#1d1e21', { roughness: 0.5 });
    const t = Math.min(d, 0.035);
    p.box(frame, 0, w, 0, h, 0, t);
    p.box(
        m.plain('#f5f3ee', { roughness: 0.9 }),
        0.025,
        w - 0.025,
        0.025,
        h - 0.025,
        t,
        t + 0.001,
    );
    p.add(
        new PlaneGeometry(w - 0.12, h - 0.12),
        m.art(seed || 'art'),
        w / 2,
        h / 2,
        t + 0.002,
    );
}
