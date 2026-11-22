// A warehouse's and a business's fit-out in 3D: a forklift, a goods lift
// rising through the floors, a zone painted on the floor, a bank of lockers
// to rent, a server rack.
import { CylinderGeometry, PlaneGeometry } from 'three';
import { STEEL } from './parts';
import type { Paint, Parts, Size } from './parts';

export function forklift(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    // A counterbalance forklift: body and its weight, the guard over
    // its seat, the mast and its forks out in front (its front is +z)
    const body = m.plain(paint.colour, { roughness: 0.5 });
    const dark = m.plain('#2b2e33', { roughness: 0.6 });
    const steel = m.plain('#9aa1a9', {
        roughness: 0.35,
        metalness: 0.7,
    });
    const front = d * 0.35;
    p.box(body, 0.05, w - 0.05, 0.2, 1.05, front, d - 0.15);
    p.box(dark, 0.08, w - 0.08, 0.25, 1.15, d - 0.45, d);
    for (const x of [0.06, w - 0.06]) {
        p.post(dark, x, front + 0.25, 0.03, 1.05, h, 0.03, 8);
        p.post(dark, x, d - 0.5, 0.03, 1.05, h, 0.03, 8);
    }
    p.box(dark, 0.03, w - 0.03, h - 0.04, h, front + 0.2, d - 0.45);
    p.box(dark, 0.3, w - 0.3, 1.05, 1.3, front + 0.7, front + 1.1);
    for (const x of [0.12, w - 0.12]) {
        p.box(
            steel,
            x - 0.04,
            x + 0.04,
            0.05,
            h * 0.95,
            front - 0.05,
            front + 0.05,
        );
    }
    p.box(steel, 0.08, w - 0.08, 0.1, 0.9, front - 0.1, front - 0.05);
    for (const x of [0.3, w - 0.3]) {
        p.box(steel, x - 0.05, x + 0.05, 0.05, 0.1, 0, front - 0.1);
    }
    for (const [x, z] of [
        [0.05, front + 0.35],
        [w - 0.05, front + 0.35],
        [0.05, d - 0.35],
        [w - 0.05, d - 0.35],
    ]) {
        const wheel = new CylinderGeometry(0.22, 0.22, 0.16, 16);
        wheel.rotateZ(Math.PI / 2);
        p.add(wheel, dark, x, 0.22, z);
    }
}

export function goodsLift(p: Parts, size: Size, paint: Paint, stops: number[]) {
    const { w, d, h } = size;
    const { m } = paint;
    // A cage from the ground floor up through the floors: posts, mesh
    // sides, its car's floor, a gate on its front (+z)
    const frame = m.plain(paint.colour, {
        roughness: 0.5,
        metalness: 0.4,
    });
    const mesh = m.mesh();
    for (const [x, z] of [
        [0.05, 0.05],
        [w - 0.05, 0.05],
        [0.05, d - 0.05],
        [w - 0.05, d - 0.05],
    ]) {
        p.box(frame, x - 0.05, x + 0.05, 0, h, z - 0.05, z + 0.05);
    }
    p.box(mesh, 0.05, w - 0.05, 0, h, 0.02, 0.04);
    p.box(mesh, 0.02, 0.04, 0, h, 0.05, d - 0.05);
    p.box(mesh, w - 0.04, w - 0.02, 0, h, 0.05, d - 0.05);
    p.box(
        m.plain('#7a7f86', { roughness: 0.6, metalness: 0.5 }),
        0.1,
        w - 0.1,
        0,
        0.08,
        0.1,
        d - 0.1,
    );
    p.box(frame, 0, w, h - 0.15, h, 0, d);
    // Its gates, one at each floor, closed, a bar every 15 cm; the
    // front panelled between them
    for (const at of stops) {
        for (let x = 0.15; x < w - 0.1; x += 0.15) {
            p.box(
                frame,
                x - 0.01,
                x + 0.01,
                at + 0.1,
                at + 2.3,
                d - 0.04,
                d - 0.02,
            );
        }
        p.box(frame, 0.05, w - 0.05, at + 2.3, at + 2.38, d - 0.05, d - 0.01);
    }
    const gates = [...stops].sort((a, b) => a - b);
    gates.forEach((at, k) => {
        const next = gates[k + 1] ?? h - 0.15;
        if (next - (at + 2.38) > 0.05) {
            p.box(mesh, 0.05, w - 0.05, at + 2.38, next, d - 0.04, d - 0.02);
        }
    });
}

export function floorZone(p: Parts, size: Size, paint: Paint, words: string) {
    const { w, d } = size;
    const { m } = paint;
    // Yellow lines on the floor round where things are left, its
    // words in the middle: a drop-off, a loading zone
    const yellow = m.plain(paint.colour, { roughness: 0.6 });
    const band = 0.12;
    const at = 0.004;
    p.box(yellow, 0, w, 0, at, 0, band);
    p.box(yellow, 0, w, 0, at, d - band, d);
    p.box(yellow, 0, band, 0, at, 0, d);
    p.box(yellow, w - band, w, 0, at, 0, d);
    const painted = new PlaneGeometry(
        Math.min(w, d) * 0.8,
        Math.min(w, d) * 0.3,
    );
    painted.rotateX(-Math.PI / 2);
    p.add(painted, m.floorWords(words || 'DROP-OFF'), w / 2, at + 0.002, d / 2);
}

// A bank of small boxes to rent: a grey frame, a door to each box in
// the units' colour, four across and five up, a handle on each
export function lockerBank(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    const body = m.plain('#d7dbe0', { roughness: 0.5, metalness: 0.3 });
    const door = m.plain(paint.colour, {
        roughness: 0.4,
        metalness: 0.3,
    });
    const handle = m.plain('#e8eaed', STEEL);
    p.box(body, 0, w, 0, h, 0, d - 0.02);
    p.box(body, 0, w, 0, 0.08, d - 0.02, d);
    const across = Math.max(1, Math.round(w / 0.5));
    const up = Math.max(1, Math.round((h - 0.12) / 0.38));
    const bw = w / across;
    const bh = (h - 0.12) / up;
    for (let i = 0; i < across; i++) {
        for (let j = 0; j < up; j++) {
            const x1 = i * bw + 0.012;
            const x2 = (i + 1) * bw - 0.012;
            const y1 = 0.1 + j * bh + 0.012;
            const y2 = 0.1 + (j + 1) * bh - 0.012;
            p.box(door, x1, x2, y1, y2, d - 0.02, d);
            p.box(
                handle,
                x2 - 0.06,
                x2 - 0.03,
                (y1 + y2) / 2 - 0.04,
                (y1 + y2) / 2 + 0.04,
                d,
                d + 0.015,
            );
        }
    }
}

export function serverRack(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    const cabinet = m.plain('#09090b', {
        roughness: 0.4,
        metalness: 0.7,
    });
    const mesh = m.plain('#18181b', { roughness: 0.6 });
    const greenLed = m.plain('#22c55e', { roughness: 0.1 });
    const blueLed = m.plain('#3b82f6', { roughness: 0.1 });
    p.box(cabinet, 0, w, 0, h, 0, d);
    p.box(mesh, 0.05, w - 0.05, 0.08, h - 0.08, d - 0.02, d + 0.005);
    const bays = 8;
    for (let i = 0; i < bays; i++) {
        const y = 0.12 + (i * (h - 0.24)) / bays;
        p.box(cabinet, 0.06, w - 0.06, y, y + 0.02, d - 0.01, d + 0.008);
        p.box(greenLed, 0.08, 0.1, y + 0.04, y + 0.055, d + 0.006, d + 0.009);
        p.box(blueLed, 0.12, 0.14, y + 0.04, y + 0.055, d + 0.006, d + 0.009);
    }
}
