// A home's furniture in 3D: sofas, beds, tables and chairs, cabinets and
// shelves, the kitchen's sink, stove, fridge and washer, a dresser, a TV on
// its unit, a home bar and a treadmill.
import { CylinderGeometry } from 'three';
import type { Material } from 'three';
import { tap } from './bathroom3d';
import { deskFrame, sideChair } from './office3d';
import { legs, STEEL } from './parts';
import type { Paint, Parts, Size } from './parts';

const WOOD = '#9c7a54';
const DARK = '#2b2b2e';

export function sofa(
    p: Parts,
    size: Size,
    { colour, m }: Paint,
    seats: number,
) {
    const { w, d, h } = size;
    const fabric = m.plain(colour, { roughness: 0.95 });
    const feet = m.plain(DARK, { roughness: 0.5 });
    const arm = Math.min(0.14, w * 0.12);
    const back = Math.min(0.22, d * 0.28);
    const seat = Math.min(0.45, h * 0.55);

    // On thin steel legs, its lines square: arms as high as the cushions' backs
    const steel = m.plain('#1f2124', { roughness: 0.35, metalness: 0.6 });
    void feet;
    legs(p, steel, size, 0.14, 0.07, 0.012);
    p.soft(fabric, 0, w, 0.14, seat - 0.1, 0, d, 0.012);
    p.soft(fabric, 0, w, 0.14, h, 0, back * 0.75, 0.015);
    p.soft(fabric, 0, arm * 0.7, 0.14, seat + 0.12, 0, d, 0.012);
    p.soft(fabric, w - arm * 0.7, w, 0.14, seat + 0.12, 0, d, 0.012);
    const across = (w - arm * 2) / seats;

    for (let i = 0; i < seats; i++) {
        const x = arm + i * across;
        p.soft(
            fabric,
            x + 0.005,
            x + across - 0.005,
            seat - 0.12,
            seat,
            back,
            d - 0.02,
            0.02,
        );
        p.soft(
            fabric,
            x + 0.01,
            x + across - 0.01,
            seat,
            h - 0.04,
            back * 0.75,
            back * 0.75 + 0.12,
            0.02,
        );
    }
}

export function bed(
    p: Parts,
    size: Size,
    { colour, m }: Paint,
    pillows: number,
) {
    const { w, d, h } = size;
    const frame = m.plain(WOOD, { roughness: 0.6 });
    const sheet = m.plain(colour, { roughness: 0.95 });
    const cover = m.plain('#9fb0c4', { roughness: 0.95 });
    const top = Math.max(h, 0.3);

    p.box(frame, 0, w, 0.08, top - 0.18, 0.06, d);
    legs(p, frame, size, 0.08, 0.06, 0.03);
    // The headboard, at its back
    p.soft(frame, 0, w, 0, Math.max(top + 0.45, 0.95), 0, 0.06, 0.02);
    p.soft(sheet, 0.02, w - 0.02, top - 0.2, top, 0.07, d - 0.02, 0.06);
    p.soft(cover, 0.0, w, top - 0.12, top + 0.03, d * 0.38, d, 0.04);

    const across = (w - 0.12) / pillows;

    for (let i = 0; i < pillows; i++) {
        const x = 0.06 + i * across;
        p.soft(
            sheet,
            x + 0.03,
            x + across - 0.03,
            top,
            top + 0.12,
            0.1,
            0.1 + Math.min(0.4, d * 0.2),
            0.05,
        );
    }
}

export function table(
    p: Parts,
    size: Size,
    { colour, m }: Paint,
    round = false,
) {
    const { w, d, h } = size;
    const wood = m.plain(colour, { roughness: 0.55 });
    const thick = 0.035;

    if (round) {
        p.add(
            new CylinderGeometry(w / 2, w / 2, thick, 40),
            wood,
            w / 2,
            h - thick / 2,
            d / 2,
        );
        p.post(wood, w / 2, d / 2, 0.05, 0, h - thick);
        p.add(
            new CylinderGeometry(
                Math.min(w, d) * 0.25,
                Math.min(w, d) * 0.25,
                0.03,
                24,
            ),
            wood,
            w / 2,
            0.015,
            d / 2,
        );

        return;
    }

    p.soft(wood, 0, w, h - thick, h, 0, d, 0.008);
    legs(p, wood, size, h - thick, 0.06, 0.025);
}

export function chair(
    p: Parts,
    material: Material,
    x: number,
    z: number,
    facing: 1 | -1,
    w = 0.45,
    d = 0.48,
    h = 0.9,
) {
    // Its back away from where it faces
    const back = facing === 1 ? z - d / 2 : z + d / 2 - 0.04;
    p.soft(
        material,
        x - w / 2,
        x + w / 2,
        0.42,
        0.46,
        z - d / 2,
        z + d / 2,
        0.01,
    );
    p.soft(material, x - w / 2, x + w / 2, 0.46, h, back, back + 0.04, 0.01);

    for (const dx of [-w / 2 + 0.03, w / 2 - 0.03]) {
        for (const dz of [-d / 2 + 0.03, d / 2 - 0.03]) {
            p.post(material, x + dx, z + dz, 0.015, 0, 0.42);
        }
    }
}

export function cabinet(
    p: Parts,
    size: Size,
    { colour, m }: Paint,
    doors: number,
    worktop: string | null,
    kick = true,
) {
    const { w, d, h } = size;
    const body = m.plain(colour, { roughness: 0.6 });
    const pull = m.plain('#8d9196', STEEL);
    const gap = m.plain('#3a3936', { roughness: 0.8 });
    const top = worktop ? h - 0.04 : h;
    const base = kick ? 0.1 : 0;

    if (kick) {
        p.box(gap, 0.02, w - 0.02, 0, base, 0, d - 0.06);
    }

    p.box(body, 0, w, base, top, 0, d - 0.02);

    for (let i = 0; i < doors; i++) {
        const x0 = (w / doors) * i;
        const x1 = (w / doors) * (i + 1);
        p.box(
            body,
            x0 + 0.003,
            x1 - 0.003,
            base + 0.005,
            top - 0.005,
            d - 0.02,
            d,
        );
        const near = i % 2 ? x0 + 0.05 : x1 - 0.05;
        p.box(
            pull,
            near - 0.008,
            near + 0.008,
            top - 0.25,
            top - 0.07,
            d,
            d + 0.025,
        );
    }

    if (worktop) {
        p.box(
            m.plain(worktop, { roughness: 0.35 }),
            -0.01,
            w + 0.01,
            top,
            h,
            0,
            d + 0.02,
        );
    }
}

export function shelves(p: Parts, { w, d, h }: Size, { colour, m }: Paint) {
    const wood = m.plain(colour, { roughness: 0.6 });
    const t = 0.02;
    p.box(wood, 0, t, 0, h, 0, d);
    p.box(wood, w - t, w, 0, h, 0, d);
    p.box(wood, 0, w, 0, h, 0, 0.01);
    const count = Math.max(2, Math.round(h / 0.36));
    // Binders and books in quiet greys, navy and cream
    const books = ['#e8e5de', '#8d949c', '#2f3a45', '#c9c4ba', '#5c6670'].map(
        (c) => m.plain(c, { roughness: 0.8 }),
    );

    for (let i = 0; i <= count; i++) {
        const y = (i * (h - t)) / count;
        p.box(wood, t, w - t, y, y + t, 0.01, d);

        if (i < count) {
            let x = t + 0.02;
            let k = i;

            // Each shelf part full: books from one end, room at the other
            while (x < w - t - 0.08 - (k % 3) * 0.12) {
                const thick = 0.025 + ((k * 37) % 5) * 0.006;
                const tall = Math.min(
                    h / count - 0.06,
                    0.22 + ((k * 13) % 4) * 0.02,
                );
                p.box(
                    books[k % books.length],
                    x,
                    x + thick,
                    y + t,
                    y + t + tall,
                    0.03,
                    d - 0.03,
                );
                x += thick + 0.003;
                k++;
            }
        }
    }
}

export function coffeeTable(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    // A slab on a black steel frame, a shelf under it
    const steel = m.plain('#1f2124', {
        roughness: 0.35,
        metalness: 0.6,
    });
    const top = m.plain(paint.colour, { roughness: 0.45 });
    p.box(top, 0, w, h - 0.025, h, 0, d);
    p.box(top, 0.06, w - 0.06, 0.12, 0.135, 0.06, d - 0.06);

    for (const x of [0.04, w - 0.04]) {
        for (const z of [0.04, d - 0.04]) {
            p.box(
                steel,
                x - 0.012,
                x + 0.012,
                0,
                h - 0.025,
                z - 0.012,
                z + 0.012,
            );
        }
    }
}

export function tvUnit(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    cabinet(
        p,
        { w, d, h },
        paint,
        Math.max(2, Math.round(w / 0.6)),
        null,
        false,
    );
    const screen = Math.min(w * 0.75, 1.45);
    const black = m.plain('#111214', {
        roughness: 0.2,
        metalness: 0.3,
    });
    p.box(
        black,
        (w - screen) / 2,
        (w + screen) / 2,
        h + 0.1,
        h + 0.1 + screen * 0.56,
        d / 2 - 0.02,
        d / 2 + 0.02,
    );
    p.box(
        black,
        w / 2 - 0.15,
        w / 2 + 0.15,
        h,
        h + 0.1,
        d / 2 - 0.08,
        d / 2 + 0.08,
    );
}

export function dresser(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    const wood = m.plain(paint.colour, { roughness: 0.55 });
    p.box(wood, 0, w, h - 0.03, h, 0, d);
    p.box(wood, 0, w * 0.35, h - 0.2, h - 0.03, 0.02, d);
    legs(p, wood, size, h - 0.03, 0.04, 0.02);
    p.box(
        m.plain('#cfd8dc', { roughness: 0.05, metalness: 0.9 }),
        w * 0.2,
        w * 0.8,
        h + 0.05,
        h + 0.75,
        0.02,
        0.04,
    );
    chair(p, wood, w / 2, d + 0.25, -1, 0.4, 0.4, 0.75);
}

export function dining(p: Parts, size: Size, paint: Paint, each: number) {
    const { w, d } = size;
    const { m } = paint;
    // A white top on black steel legs, chairs on sleds along its sides
    deskFrame(p, size, m, paint.colour);
    const seat = { w: 0.45, d: 0.5, h: 0.86 };

    for (let i = 0; i < each; i++) {
        const x = (w * (i + 0.5)) / each - seat.w / 2;
        sideChair(p, seat, m, '#4a4e55', {
            ox: x,
            oz: -0.42,
            flip: false,
        });
        sideChair(p, seat, m, '#4a4e55', {
            ox: x,
            oz: d - 0.08,
            flip: true,
        });
    }
}

export function sink(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    cabinet(p, size, paint, 2, '#5d5a55');
    const steel = m.plain('#b8bcc0', STEEL);
    p.box(steel, w * 0.15, w * 0.85, h - 0.001, h + 0.004, d * 0.2, d * 0.8);
    p.box(
        m.plain('#7b7f84', STEEL),
        w * 0.2,
        w * 0.8,
        h + 0.004,
        h + 0.006,
        d * 0.25,
        d * 0.75,
    );
    tap(p, steel, w / 2, h, d * 0.12);
}

export function stove(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    cabinet(p, size, paint, 1, '#151517');

    for (const x of [0.27, 0.73]) {
        for (const z of [0.27, 0.73]) {
            p.add(
                new CylinderGeometry(
                    Math.min(w, d) * 0.13,
                    Math.min(w, d) * 0.13,
                    0.008,
                    24,
                ),
                m.plain('#3a3a3d', { roughness: 0.4 }),
                w * x,
                h + 0.004,
                d * z,
            );
        }
    }
}

export function fridge(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    const body = m.plain(paint.colour, {
        roughness: 0.3,
        metalness: 0.4,
    });
    const pull = m.plain('#8d9196', STEEL);
    p.soft(body, 0, w, 0.02, h * 0.68 - 0.005, 0, d, 0.02);
    p.soft(body, 0, w, h * 0.68 + 0.005, h, 0, d, 0.02);
    p.box(pull, w - 0.08, w - 0.06, h * 0.4, h * 0.62, d, d + 0.03);
    p.box(pull, w - 0.08, w - 0.06, h * 0.72, h * 0.85, d, d + 0.03);
}

export function washer(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    p.soft(m.plain(paint.colour, { roughness: 0.4 }), 0, w, 0, h, 0, d, 0.02);
    const door = Math.min(w, h) * 0.3;
    p.add(
        new CylinderGeometry(door, door, 0.03, 28),
        m.plain('#a9b0b6', STEEL),
        w / 2,
        h * 0.45,
        d,
        { x: Math.PI / 2 },
    );
    p.add(
        new CylinderGeometry(door * 0.75, door * 0.75, 0.035, 28),
        m.plain('#334049', { roughness: 0.1 }),
        w / 2,
        h * 0.45,
        d,
        { x: Math.PI / 2 },
    );
}

export function barCounter(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    const base = m.plain(paint.colour, { roughness: 0.6 });
    const top = m.plain('#f1f5f9', { roughness: 0.2, metalness: 0.1 });
    const chrome = m.plain('#94a3b8', STEEL);
    p.box(base, 0.05, w - 0.05, 0, h - 0.05, 0.05, d - 0.08);
    p.box(top, 0, w, h - 0.05, h, 0, d);
    p.post(chrome, 0.08, d - 0.02, 0.012, 0, 0.22);
    p.post(chrome, w - 0.08, d - 0.02, 0.012, 0, 0.22);
    p.box(chrome, 0.08, w - 0.08, 0.2, 0.23, d - 0.03, d - 0.01);
}

export function barStool(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    const steel = m.plain('#334155', STEEL);
    const seatMat = m.plain(paint.colour, { roughness: 0.8 });
    legs(p, steel, { w, d, h }, h - 0.06, 0.06, 0.012);
    p.box(steel, 0.06, w - 0.06, 0.27, 0.29, 0.05, 0.07);
    p.box(steel, 0.06, w - 0.06, 0.27, 0.29, d - 0.07, d - 0.05);
    p.box(steel, 0.05, 0.07, 0.27, 0.29, 0.06, d - 0.06);
    p.box(steel, w - 0.07, w - 0.05, 0.27, 0.29, 0.06, d - 0.06);
    const seat = new CylinderGeometry(
        Math.min(w, d) * 0.45,
        Math.min(w, d) * 0.45,
        0.06,
        24,
    );
    p.add(seat, seatMat, w / 2, h - 0.03, d / 2);
}

export function treadmill(p: Parts, size: Size, paint: Paint) {
    const { w, d, h } = size;
    const { m } = paint;
    const dark = m.plain('#0f172a', { roughness: 0.5 });
    const belt = m.plain('#1e293b', { roughness: 0.95 });
    const consoleMat = m.plain('#38bdf8', { roughness: 0.2 });
    const steel = m.plain('#64748b', STEEL);
    p.box(dark, 0.04, w - 0.04, 0, 0.18, 0.15, d - 0.05);
    p.box(belt, 0.12, w - 0.12, 0.18, 0.19, 0.25, d - 0.1);
    p.post(steel, 0.1, 0.35, 0.025, 0.18, h * 0.85);
    p.post(steel, w - 0.1, 0.35, 0.025, 0.18, h * 0.85);
    p.box(steel, 0.08, 0.12, h * 0.68, h * 0.72, 0.35, d * 0.55);
    p.box(steel, w - 0.12, w - 0.08, h * 0.68, h * 0.72, 0.35, d * 0.55);
    p.box(dark, 0.12, w - 0.12, h * 0.8, h, 0.1, 0.3);
    p.box(consoleMat, 0.25, w - 0.25, h * 0.86, h * 0.96, 0.18, 0.22);
}
