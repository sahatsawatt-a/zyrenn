// What stands round a building in 3D: a car, bollards, parking bays and a
// lot's painted lines, a pylon sign, a hedge, solar panels, a swimming pool
// and its loungers.
import { BoxGeometry, CylinderGeometry, PlaneGeometry } from 'three';
import { parkingLines } from '@/features/floorplans/furniture';
import { legs, STEEL } from './parts';
import type { Paint, Parts, Size } from './parts';

export function car(p: Parts, { w, d, h }: Size, { colour, m }: Paint) {
    const paint = m.plain(colour, { roughness: 0.25, metalness: 0.6 });
    const glass = m.plain('#27313b', { roughness: 0.1, metalness: 0.2 });
    const tyre = m.plain('#1d1d1f', { roughness: 0.9 });
    const wheel = Math.min(0.34, h * 0.24);
    p.soft(paint, 0, w, wheel * 0.6, h * 0.55, 0, d, 0.12);
    p.soft(glass, w * 0.08, w * 0.92, h * 0.5, h, d * 0.28, d * 0.75, 0.12);

    for (const z of [d * 0.17, d * 0.8]) {
        for (const x of [0.12, w - 0.12]) {
            p.add(
                new CylinderGeometry(wheel, wheel, 0.22, 20),
                tyre,
                x,
                wheel,
                z,
                { z: Math.PI / 2 },
            );
        }
    }
}

export function bollard(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    // Yellow steel, a black band near its top
    const r = Math.min(w, d) / 2;
    p.post(
        m.plain(paint.colour, { roughness: 0.45 }),
        w / 2,
        d / 2,
        r,
        0,
        h * 0.82,
        r,
        16,
    );
    p.post(
        m.plain('#1d1f22', { roughness: 0.5 }),
        w / 2,
        d / 2,
        r * 1.01,
        h * 0.82,
        h * 0.9,
        r * 1.01,
        16,
    );
    p.post(
        m.plain(paint.colour, { roughness: 0.45 }),
        w / 2,
        d / 2,
        r,
        h * 0.9,
        h,
        r * 0.92,
        16,
    );
}

export function parkingBay(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    // Its white lines -- both sides and the back -- painted on the
    // paving it is put on, as the reference's are
    const deck = Math.max(h, 0.02);
    const line = m.plain('#f4f4f2', { roughness: 0.8 });
    p.box(line, 0, 0.1, deck, deck + 0.004, 0, d);
    p.box(line, w - 0.1, w, deck, deck + 0.004, 0, d);
    p.box(line, 0, w, deck, deck + 0.004, d - 0.1, d);
}

export function parkingLot(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    // Asphalt, its bays' white lines as many as fit (furniture.ts
    // lays them out, as the plan draws them)
    const deck = Math.max(h, 0.02);
    const tar = m.plain(paint.colour, { roughness: 0.95 });
    const line = m.plain('#f4f4f2', { roughness: 0.8 });
    p.box(tar, 0, w, 0, deck, 0, d);
    for (const [x1, y1, x2, y2] of parkingLines(w * 100, d * 100)) {
        const [ax, az, bx, bz] = [x1, y1, x2, y2].map((v) => v / 100);
        p.box(
            line,
            Math.min(ax, bx) - (ax === bx ? 0.05 : 0),
            Math.max(ax, bx) + (ax === bx ? 0.05 : 0),
            deck,
            deck + 0.004,
            Math.min(az, bz) - (az === bz ? 0.05 : 0),
            Math.max(az, bz) + (az === bz ? 0.05 : 0),
        );
    }
}

export function pylonSign(p: Parts, size: Size, paint: Paint, words: string) {
    const { w, d, h } = size;
    const { m } = paint;
    // A pylon: dark, its words in yellow down its face
    const body = m.plain(paint.colour, {
        roughness: 0.5,
        metalness: 0.2,
    });
    p.box(body, 0, w, 0, h, 0, d);
    const face = m.signFace(words || 'STORAGE');
    for (const z of [-0.005, d + 0.005]) {
        const panel = new PlaneGeometry(w * 0.86, h * 0.62);
        if (z < 0) {
            panel.rotateY(Math.PI);
        }
        p.add(panel, face, w / 2, h * 0.6, z);
    }
}

export function hedge(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    // Clipped box: a little narrower at the top, as hedges are cut
    const leaf = m.plain(paint.colour, { roughness: 0.95 });
    p.box(leaf, 0, w, 0, h * 0.75, 0, d);
    p.box(leaf, 0.03, w - 0.03, h * 0.75, h, 0.05, d - 0.05);
}

export function solarPanel(p: Parts, size: Size, paint: Paint) {
    const { w, d } = size;
    const { m } = paint;
    const rack = m.plain('#94a3b8', STEEL);
    const cells = m.plain('#1e3a8a', {
        roughness: 0.1,
        metalness: 0.6,
    });
    p.post(rack, 0.1, 0.1, 0.015, 0, 0.28);
    p.post(rack, w - 0.1, 0.1, 0.015, 0, 0.28);
    p.post(rack, 0.1, d - 0.1, 0.015, 0, 0.06);
    p.post(rack, w - 0.1, d - 0.1, 0.015, 0, 0.06);
    const panel = new BoxGeometry(w - 0.04, 0.025, d - 0.04);
    panel.rotateX(-0.22);
    p.add(panel, cells, w / 2, 0.2, d / 2);
}

export function swimmingPool(p: Parts, size: Size, paint: Paint) {
    const { w, d } = size;
    const { m } = paint;
    const stone = m.plain('#e2e8f0', { roughness: 0.6 });
    const water = m.plain('#38bdf8', {
        roughness: 0.05,
        metalness: 0.1,
    });
    const rim = 0.25;
    const copingH = 0.06;
    p.box(stone, 0, w, 0, copingH, 0, rim);
    p.box(stone, 0, w, 0, copingH, d - rim, d);
    p.box(stone, 0, rim, 0, copingH, rim, d - rim);
    p.box(stone, w - rim, w, 0, copingH, rim, d - rim);
    p.box(water, rim, w - rim, 0, copingH * 0.7, rim, d - rim);
    const chrome = m.plain('#cbd5e1', STEEL);
    p.post(chrome, rim + 0.3, rim + 0.15, 0.02, 0, copingH + 0.6);
    p.post(chrome, rim + 0.7, rim + 0.15, 0.02, 0, copingH + 0.6);
    p.box(
        chrome,
        rim + 0.3,
        rim + 0.7,
        copingH + 0.2,
        copingH + 0.23,
        rim + 0.13,
        rim + 0.17,
    );
    p.box(
        chrome,
        rim + 0.3,
        rim + 0.7,
        copingH + 0.4,
        copingH + 0.43,
        rim + 0.13,
        rim + 0.17,
    );
}

export function sunLounger(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    const frame = m.plain('#e2e8f0', STEEL);
    const cushion = m.plain(paint.colour, { roughness: 0.85 });
    legs(p, frame, { w, d, h }, 0.28, 0.04, 0.015);
    p.box(frame, 0.02, w - 0.02, 0.26, 0.3, 0.02, d - 0.02);
    p.soft(cushion, 0.03, w - 0.03, 0.3, 0.38, 0.65, d - 0.03, 0.02);
    p.soft(cushion, 0.04, w - 0.04, 0.35, 0.43, 0.05, 0.65, 0.02);
    p.soft(cushion, 0.08, w - 0.08, 0.43, 0.5, 0.08, 0.28, 0.03);
}
