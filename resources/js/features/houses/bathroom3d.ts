// A bathroom's and a washroom's fittings in 3D: toilet, vanity, mirror,
// hand dryer, basin and its tap, shower, bathtub, urinal.
import { CylinderGeometry } from 'three';
import type { Material } from 'three';
import { PORCELAIN, STEEL } from './parts';
import type { Paint, Parts, Size } from './parts';
import type { HouseMaterials } from './materials';

export function toilet(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    // Hung off a tiled ledge that hides its cistern, a steel flush plate on it
    const white = m.plain('#ffffff', PORCELAIN);
    const ledge = Math.min(0.2, d * 0.28);
    p.box(m.finish('tile', '#e6e2da'), 0, w, 0, h, 0, ledge);
    p.box(
        m.plain('#c4c8cc', STEEL),
        w / 2 - 0.12,
        w / 2 + 0.12,
        h - 0.02,
        h + 0.004,
        ledge * 0.25,
        ledge * 0.85,
    );
    // The pan, clear of the floor, its seat and lid
    const long = d - ledge - 0.02;
    const pan = new CylinderGeometry(0.5, 0.4, 0.2, 28);
    pan.scale(w * 0.9, 1, long);
    p.add(pan, white, w / 2, 0.32, ledge + long / 2);
    p.soft(white, w * 0.1, w * 0.9, 0.22, 0.42, ledge, ledge + 0.12, 0.03);
    const seat = new CylinderGeometry(0.5, 0.5, 0.025, 28);
    seat.scale(w * 0.94, 1, long);
    p.add(seat, white, w / 2, 0.435, ledge + long / 2);
}

/**
 * A vanity: a stone top on a slim cabinet hung off the wall, a basin set in
 * it every 80 cm or so, each with its tap.
 */
export function vanity(
    p: Parts,
    { w, d, h }: Size,
    m: HouseMaterials,
    colour: string,
) {
    const top = m.plain(colour, { roughness: 0.35 });
    const white = m.plain('#ffffff', PORCELAIN);
    const steel = m.plain('#b8bcc0', STEEL);
    p.box(
        m.plain('#4a4f55', { roughness: 0.6 }),
        0.02,
        w - 0.02,
        h - 0.4,
        h - 0.04,
        0,
        d - 0.04,
    );
    p.box(top, 0, w, h - 0.04, h, 0, d);
    const basins = Math.max(1, Math.round(w / 0.8));

    for (let k = 0; k < basins; k++) {
        const x = (w * (k + 0.5)) / basins;
        const bowl = new CylinderGeometry(0.5, 0.42, 0.02, 28);
        bowl.scale(Math.min(0.5, w / basins - 0.15), 1, d * 0.55);
        p.add(bowl, white, x, h + 0.001, d * 0.55);
        tap(p, steel, x, h, 0.08);
    }
}

/** A mirror on the wall: glass in a slim dark frame. */
export function mirror(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    p.box(m.plain('#2a2c30', STEEL), 0, w, 0, h, 0, d * 0.6);
    p.box(
        m.plain('#dfe8ee', { roughness: 0.02, metalness: 0.95 }),
        0.015,
        w - 0.015,
        0.015,
        h - 0.015,
        d * 0.6,
        d,
    );
}

/** A hand dryer: a brushed-steel box, its outlet underneath. */
export function handDryer(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    p.soft(m.plain('#c4c8cc', STEEL), 0, w, 0.04, h, 0, d, 0.04);
    p.box(
        m.plain('#1d1e21', { roughness: 0.6 }),
        w * 0.2,
        w * 0.8,
        0.02,
        0.04,
        d * 0.3,
        d * 0.85,
    );
}

export function basin(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const white = m.plain('#ffffff', PORCELAIN);
    const steel = m.plain('#b8bcc0', STEEL);
    p.box(
        m.plain('#d9d4cb', { roughness: 0.6 }),
        0.03,
        w - 0.03,
        0.15,
        h - 0.14,
        0,
        d - 0.05,
    );
    p.soft(white, 0, w, h - 0.14, h, 0, d, 0.03);
    p.box(
        m.plain('#dfe5ea', { roughness: 0.1 }),
        w * 0.18,
        w * 0.82,
        h - 0.005,
        h + 0.001,
        d * 0.25,
        d * 0.85,
    );
    tap(p, steel, w / 2, h, 0.08);
}

export function tap(
    p: Parts,
    steel: Material,
    x: number,
    y: number,
    z: number,
) {
    p.post(steel, x, z, 0.014, y, y + 0.2);
    p.box(steel, x - 0.012, x + 0.012, y + 0.17, y + 0.2, z, z + 0.14);
}

export function shower(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const tray = m.plain('#f4f4f4', PORCELAIN);
    const steel = m.plain('#b8bcc0', STEEL);
    const glass = m.glass();
    p.box(tray, 0, w, 0, 0.05, 0, d);
    // Glass on its open sides: the front and the right
    p.box(glass, 0, w, 0.05, h, d - 0.01, d);
    p.box(glass, w - 0.01, w, 0.05, h, 0, d - 0.01);
    p.box(steel, w - 0.02, w, h - 0.02, h, 0, d);
    p.post(steel, w / 2, 0.03, 0.012, 1.0, Math.min(2.05, h + 0.1));
    p.add(
        new CylinderGeometry(0.09, 0.09, 0.02, 20),
        steel,
        w / 2,
        Math.min(2.0, h + 0.05),
        0.15,
    );
}

export function bathtub(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
    const white = m.plain('#ffffff', PORCELAIN);
    p.soft(white, 0, w, 0, h, 0, d, 0.04);
    // Its inside seen from above: a shallower basin, paler
    p.soft(
        m.plain('#e6edf2', { roughness: 0.1 }),
        0.07,
        w - 0.07,
        h - 0.02,
        h + 0.002,
        0.07,
        d - 0.07,
        0.15,
    );
    tap(p, m.plain('#b8bcc0', STEEL), 0.12, h, d / 2);
}

export function urinal(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    const white = m.plain('#ffffff', PORCELAIN);
    const chrome = m.plain('#c4c8cc', STEEL);
    const bowl = new CylinderGeometry(w * 0.45, w * 0.25, h * 0.7, 24);
    bowl.scale(1, 1, (d * 0.8) / (w * 0.45));
    p.add(bowl, white, w / 2, h * 0.4, d * 0.5);
    p.box(white, 0.02, w - 0.02, h * 0.15, h * 0.85, 0, d * 0.15);
    p.post(chrome, w / 2, d * 0.08, 0.012, h * 0.85, h + 0.15);
    p.box(chrome, w / 2 - 0.04, w / 2 + 0.04, h + 0.08, h + 0.14, 0, d * 0.12);
}
