// Furniture in 3D (#140): each piece of the plan's catalogue (floorplans/
// furniture.ts) made of a few plain shapes -- a bed's frame, mattress and
// pillows, a sofa's seat, back and arms, a table's top and legs -- built to
// the size its item has now, not the catalogue's, so a piece made longer on
// the plan is longer here. A piece is built in its own box: x across its
// width, z down its depth from its back (the box's top edge on the plan,
// where a bed's head and a sofa's back are), y up from the floor. Its shapes
// are merged by material, so a sofa is two or three meshes, not twenty.
import {
    BoxGeometry,
    CylinderGeometry,
    Group,
    PlaneGeometry,
    Mesh,
} from 'three';
import type { BufferGeometry, Material } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { parkingLines, pieceOf } from '@/features/floorplans/furniture';
import type { HouseMaterials } from './materials';
import { metreUv } from './materials';
import {
    accessPillar,
    cameraPole,
    evCharger,
    bollardLight,
    canopy,
    cctvCamera,
    cladding,
    entrySteps,
    fence,
    lightLine,
    planter,
    ramp,
    slidingGate,
    swingGate,
    tree,
    wallLight,
    wallSign,
} from './outdoor3d';
import {
    cartonStack,
    kiosk,
    mobileRack,
    retailShelf,
    speedGate,
    stockRack,
} from './storage3d';
import {
    artwork,
    credenza,
    deskFrame,
    executiveChair,
    floorLamp,
    meetingTable,
    monitorDesk,
    receptionDesk,
    sideChair,
    tallPlant,
    taskChair,
    wallScreen,
    whiteboard,
    workstation,
} from './office3d';

/** The shapes of one thing (a piece, a door, a stair), kept by material until they are merged. */
export class Parts {
    private byMaterial = new Map<Material, BufferGeometry[]>();

    add(
        geometry: BufferGeometry,
        material: Material,
        x: number,
        y: number,
        z: number,
        turn?: { x?: number; y?: number; z?: number },
    ) {
        if (turn?.x) {
            geometry.rotateX(turn.x);
        }

        if (turn?.y) {
            geometry.rotateY(turn.y);
        }

        if (turn?.z) {
            geometry.rotateZ(turn.z);
        }

        geometry.translate(x, y, z);
        // Merged pieces must all have the same attributes, indexed or not
        const plain = geometry.index ? geometry.toNonIndexed() : geometry;

        if (plain !== geometry) {
            geometry.dispose();
        }

        for (const name of Object.keys(plain.attributes)) {
            if (!['position', 'normal', 'uv'].includes(name)) {
                plain.deleteAttribute(name);
            }
        }

        const list = this.byMaterial.get(material) ?? [];
        list.push(plain);
        this.byMaterial.set(material, list);
    }

    /** A box by its two corners' ranges. */
    box(
        material: Material,
        x0: number,
        x1: number,
        y0: number,
        y1: number,
        z0: number,
        z1: number,
    ) {
        const w = Math.max(x1 - x0, 0.002);
        const h = Math.max(y1 - y0, 0.002);
        const d = Math.max(z1 - z0, 0.002);
        this.add(
            new BoxGeometry(w, h, d),
            material,
            (x0 + x1) / 2,
            (y0 + y1) / 2,
            (z0 + z1) / 2,
        );
    }

    /** A box with its edges rounded, `r` metres. */
    soft(
        material: Material,
        x0: number,
        x1: number,
        y0: number,
        y1: number,
        z0: number,
        z1: number,
        r = 0.03,
    ) {
        const w = Math.max(x1 - x0, 0.01);
        const h = Math.max(y1 - y0, 0.01);
        const d = Math.max(z1 - z0, 0.01);
        const radius = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
        this.add(
            new RoundedBoxGeometry(w, h, d, 2, Math.max(radius, 0.001)),
            material,
            (x0 + x1) / 2,
            (y0 + y1) / 2,
            (z0 + z1) / 2,
        );
    }

    /** An upright cylinder standing on y0. */
    post(
        material: Material,
        x: number,
        z: number,
        radius: number,
        y0: number,
        y1: number,
        top = radius,
        sides = 12,
    ) {
        this.add(
            new CylinderGeometry(top, radius, Math.max(y1 - y0, 0.002), sides),
            material,
            x,
            (y0 + y1) / 2,
            z,
        );
    }

    /** Merged by material into meshes, in a group named for the piece. */
    group(name: string): Group {
        const group = new Group();
        group.name = name;

        for (const [material, geometries] of this.byMaterial) {
            const merged =
                geometries.length === 1
                    ? geometries[0]
                    : mergeGeometries(geometries, false);

            if (geometries.length > 1) {
                geometries.forEach((geometry) => geometry.dispose());
            }

            if (!merged) {
                continue;
            }

            const mesh = new Mesh(merged, material);
            mesh.name = `${name} (${material.name})`;
            mesh.castShadow = !material.transparent;
            mesh.receiveShadow = true;
            group.add(mesh);
        }

        return group;
    }
}

type Size = { w: number; d: number; h: number };
type Paint = { colour: string; m: HouseMaterials };

const WOOD = '#9c7a54';
const DARK = '#2b2b2e';
const STEEL = { roughness: 0.3, metalness: 0.85 };
const PORCELAIN = { roughness: 0.15 };

/** Four legs under a top, set in from its corners. */
function legs(
    p: Parts,
    material: Material,
    { w, d }: Size,
    top: number,
    inset = 0.05,
    radius = 0.02,
) {
    for (const x of [inset, w - inset]) {
        for (const z of [inset, d - inset]) {
            p.post(material, x, z, radius, 0, top);
        }
    }
}

function sofa(p: Parts, size: Size, { colour, m }: Paint, seats: number) {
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

function bed(p: Parts, size: Size, { colour, m }: Paint, pillows: number) {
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

function table(p: Parts, size: Size, { colour, m }: Paint, round = false) {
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

function chair(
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

function cabinet(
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

function toilet(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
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
function vanity(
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
function mirror(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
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
function handDryer(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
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

function basin(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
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

function tap(p: Parts, steel: Material, x: number, y: number, z: number) {
    p.post(steel, x, z, 0.014, y, y + 0.2);
    p.box(steel, x - 0.012, x + 0.012, y + 0.17, y + 0.2, z, z + 0.14);
}

function car(p: Parts, { w, d, h }: Size, { colour, m }: Paint) {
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

function shower(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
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

function bathtub(p: Parts, { w, d, h }: Size, m: HouseMaterials) {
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

function shelves(p: Parts, { w, d, h }: Size, { colour, m }: Paint) {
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

/**
 * A piece of furniture at the size given (metres): `id` names it in the
 * catalogue; one it doesn't know is a plain box. Its box's back-left corner
 * is at the origin, on the floor.
 */
export function furnitureModel(
    id: string,
    size: Size,
    colour: string | undefined,
    m: HouseMaterials,
    name = id,
    /** What a sign says: its item's words. */
    words = '',
    /** A lift's floors, metres up it from its foot: a gate at each. */
    stops: number[] = [0],
): Group {
    const p = new Parts();
    const { w, d, h } = size;
    const paint: Paint = {
        colour: colour ?? pieceOf(id)?.colour ?? '#b8b0a4',
        m,
    };

    switch (id) {
        case 'sofa-3':
            sofa(p, size, paint, 3);
            break;
        case 'sofa-2':
            sofa(p, size, paint, 2);
            break;
        case 'armchair':
            sofa(p, size, paint, 1);
            break;
        case 'coffee-table': {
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

            break;
        }
        case 'tv-unit': {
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
            break;
        }
        case 'bookshelf':
            shelves(p, size, paint);
            break;
        case 'rug':
            p.box(
                m.plain(paint.colour, { roughness: 1 }),
                0,
                w,
                0,
                Math.max(h, 0.008),
                0,
                d,
            );
            break;
        case 'plant':
            tallPlant(p, size, m, paint.colour);
            break;
        case 'bed-king':
        case 'bed-queen':
            bed(p, size, paint, 2);
            break;
        case 'bed-single':
            bed(p, size, paint, 1);
            break;
        case 'nightstand':
        case 'shoe-cabinet':
            cabinet(p, size, paint, id === 'nightstand' ? 1 : 2, null, false);
            break;
        case 'wardrobe':
            cabinet(
                p,
                size,
                paint,
                Math.max(2, Math.round(w / 0.5)),
                null,
                true,
            );
            break;
        case 'dresser': {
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
            break;
        }
        case 'dining-4':
        case 'dining-6': {
            // A white top on black steel legs, chairs on sleds along its sides
            deskFrame(p, size, m, paint.colour);
            const each = id === 'dining-4' ? 2 : 3;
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

            break;
        }
        case 'round-table':
            table(p, size, paint, true);
            break;
        case 'chair':
            sideChair(p, size, m, paint.colour);
            break;
        case 'counter':
            cabinet(
                p,
                size,
                paint,
                Math.max(1, Math.round(w / 0.6)),
                '#5d5a55',
            );
            break;
        case 'island':
            cabinet(
                p,
                size,
                paint,
                Math.max(1, Math.round(w / 0.6)),
                '#ece9e2',
            );
            break;
        case 'wall-cabinet':
            cabinet(
                p,
                size,
                paint,
                Math.max(1, Math.round(w / 0.5)),
                null,
                false,
            );
            break;
        case 'sink': {
            cabinet(p, size, paint, 2, '#5d5a55');
            const steel = m.plain('#b8bcc0', STEEL);
            p.box(
                steel,
                w * 0.15,
                w * 0.85,
                h - 0.001,
                h + 0.004,
                d * 0.2,
                d * 0.8,
            );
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
            break;
        }
        case 'stove': {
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

            break;
        }
        case 'fridge': {
            const body = m.plain(paint.colour, {
                roughness: 0.3,
                metalness: 0.4,
            });
            const pull = m.plain('#8d9196', STEEL);
            p.soft(body, 0, w, 0.02, h * 0.68 - 0.005, 0, d, 0.02);
            p.soft(body, 0, w, h * 0.68 + 0.005, h, 0, d, 0.02);
            p.box(pull, w - 0.08, w - 0.06, h * 0.4, h * 0.62, d, d + 0.03);
            p.box(pull, w - 0.08, w - 0.06, h * 0.72, h * 0.85, d, d + 0.03);
            break;
        }
        case 'washer': {
            p.soft(
                m.plain(paint.colour, { roughness: 0.4 }),
                0,
                w,
                0,
                h,
                0,
                d,
                0.02,
            );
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
            break;
        }
        case 'toilet':
            toilet(p, size, m);
            break;
        case 'basin':
            basin(p, size, m);
            break;
        case 'bathtub':
            bathtub(p, size, m);
            break;
        case 'shower':
            shower(p, size, m);
            break;
        case 'vanity':
            vanity(p, size, m, paint.colour);
            break;
        case 'mirror':
            mirror(p, size, m);
            break;
        case 'hand-dryer':
            handDryer(p, size, m);
            break;
        case 'entry-steps':
            entrySteps(p, size, m, paint.colour);
            break;
        case 'ramp':
            ramp(p, size, m, paint.colour);
            break;
        case 'retail-shelf':
            retailShelf(p, size, m);
            break;
        case 'stock-rack':
            stockRack(p, size, m);
            break;
        case 'mobile-rack':
            mobileRack(p, size, m);
            break;
        case 'carton-stack':
            cartonStack(p, size, m);
            break;
        case 'speed-gate':
            speedGate(p, size, m);
            break;
        case 'kiosk':
            kiosk(p, size, m);
            break;
        case 'cctv-camera':
            cctvCamera(p, size, m);
            break;
        case 'access-pillar':
            accessPillar(p, size, m);
            break;
        case 'ev-charger':
            evCharger(p, size, m);
            break;
        case 'camera-pole':
            cameraPole(p, size, m);
            break;
        case 'light-line':
            lightLine(p, size, m, paint.colour);
            break;
        case 'fence':
            fence(p, size, m, paint.colour);
            break;
        case 'sliding-gate':
            slidingGate(p, size, m, paint.colour);
            break;
        case 'swing-gate':
            swingGate(p, size, m, paint.colour);
            break;
        case 'desk':
            deskFrame(p, size, m, paint.colour);
            break;
        case 'workstation':
            workstation(p, size, m, paint.colour);
            break;
        case 'meeting-table':
            meetingTable(p, size, m, paint.colour);
            break;
        case 'credenza':
            credenza(p, size, m, paint.colour);
            break;
        case 'whiteboard':
            whiteboard(p, size, m);
            break;
        case 'wall-screen':
            wallScreen(p, size, m);
            break;
        // A shop's counter: a high front people lean on, coloured, and a
        // work top behind it at desk height
        case 'reception-desk':
            receptionDesk(p, size, m, paint.colour);
            break;
        case 'monitor-wall':
            monitorDesk(p, size, m, paint.colour);
            break;
        // A bank of small boxes to rent: a grey frame, a door to each box in
        // the units' colour, four across and five up, a handle on each
        case 'locker-bank': {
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
            break;
        }
        case 'filing-cabinet':
            cabinet(p, { w, d, h }, paint, 1, null, false);
            for (let k = 1; k < 4; k++) {
                p.box(
                    m.plain('#5c6166', STEEL),
                    w * 0.35,
                    w * 0.65,
                    (h * k) / 4 + 0.04,
                    (h * k) / 4 + 0.06,
                    d,
                    d + 0.02,
                );
            }
            break;
        case 'executive-chair':
            executiveChair(p, size, m, paint.colour);
            break;
        case 'floor-lamp':
            floorLamp(p, size, m);
            break;
        case 'artwork':
            artwork(p, size, m, words || name);
            break;
        case 'office-chair':
            taskChair(p, size, m, paint.colour);
            break;
        case 'car':
            car(p, size, paint);
            break;
        case 'bollard': {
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
            break;
        }
        case 'tree':
            tree(p, size, m, paint.colour);
            break;
        case 'planter':
            planter(p, size, m, paint.colour);
            break;
        case 'wall-sign':
            wallSign(p, size, m, words);
            break;
        case 'cladding':
            cladding(p, size, m, paint.colour);
            break;
        case 'canopy':
            canopy(p, size, m);
            break;
        case 'wall-light':
            wallLight(p, size, m);
            break;
        case 'bollard-light':
            bollardLight(p, size, m);
            break;
        case 'parking-bay': {
            // Its white lines -- both sides and the back -- painted on the
            // paving it is put on, as the reference's are
            const deck = Math.max(h, 0.02);
            const line = m.plain('#f4f4f2', { roughness: 0.8 });
            p.box(line, 0, 0.1, deck, deck + 0.004, 0, d);
            p.box(line, w - 0.1, w, deck, deck + 0.004, 0, d);
            p.box(line, 0, w, deck, deck + 0.004, d - 0.1, d);
            break;
        }
        case 'floor-zone': {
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
            p.add(
                painted,
                m.floorWords(words || 'DROP-OFF'),
                w / 2,
                at + 0.002,
                d / 2,
            );
            break;
        }
        case 'forklift': {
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
            break;
        }
        case 'goods-lift': {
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
                p.box(
                    frame,
                    0.05,
                    w - 0.05,
                    at + 2.3,
                    at + 2.38,
                    d - 0.05,
                    d - 0.01,
                );
            }
            const gates = [...stops].sort((a, b) => a - b);
            gates.forEach((at, k) => {
                const next = gates[k + 1] ?? h - 0.15;
                if (next - (at + 2.38) > 0.05) {
                    p.box(
                        mesh,
                        0.05,
                        w - 0.05,
                        at + 2.38,
                        next,
                        d - 0.04,
                        d - 0.02,
                    );
                }
            });
            break;
        }
        case 'paving':
            p.box(m.finish('polished'), 0, w, 0, Math.max(h, 0.02), 0, d);
            break;
        case 'lawn':
            p.box(m.grass(), 0, w, 0, Math.max(h, 0.02), 0, d);
            break;
        case 'hedge': {
            // Clipped box: a little narrower at the top, as hedges are cut
            const leaf = m.plain(paint.colour, { roughness: 0.95 });
            p.box(leaf, 0, w, 0, h * 0.75, 0, d);
            p.box(leaf, 0.03, w - 0.03, h * 0.75, h, 0.05, d - 0.05);
            break;
        }
        case 'parking-lot': {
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

            break;
        }
        case 'sign': {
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
            break;
        }
        // Cast in the walls' own concrete: a pile's column, showing inside
        // as a bump in the wall
        case 'concrete-column':
            p.add(
                metreUv(new BoxGeometry(w, Math.max(h, 0.01), d)),
                m.finish('concrete'),
                w / 2,
                Math.max(h, 0.01) / 2,
                d / 2,
            );
            break;
        case 'swimming-pool': {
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
            break;
        }
        case 'sun-lounger': {
            const frame = m.plain('#e2e8f0', STEEL);
            const cushion = m.plain(paint.colour, { roughness: 0.85 });
            legs(p, frame, { w, d, h }, 0.28, 0.04, 0.015);
            p.box(frame, 0.02, w - 0.02, 0.26, 0.3, 0.02, d - 0.02);
            p.soft(cushion, 0.03, w - 0.03, 0.3, 0.38, 0.65, d - 0.03, 0.02);
            p.soft(cushion, 0.04, w - 0.04, 0.35, 0.43, 0.05, 0.65, 0.02);
            p.soft(cushion, 0.08, w - 0.08, 0.43, 0.5, 0.08, 0.28, 0.03);
            break;
        }
        case 'bar-counter': {
            const base = m.plain(paint.colour, { roughness: 0.6 });
            const top = m.plain('#f1f5f9', { roughness: 0.2, metalness: 0.1 });
            const chrome = m.plain('#94a3b8', STEEL);
            p.box(base, 0.05, w - 0.05, 0, h - 0.05, 0.05, d - 0.08);
            p.box(top, 0, w, h - 0.05, h, 0, d);
            p.post(chrome, 0.08, d - 0.02, 0.012, 0, 0.22);
            p.post(chrome, w - 0.08, d - 0.02, 0.012, 0, 0.22);
            p.box(chrome, 0.08, w - 0.08, 0.2, 0.23, d - 0.03, d - 0.01);
            break;
        }
        case 'bar-stool': {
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
            break;
        }
        case 'treadmill': {
            const dark = m.plain('#0f172a', { roughness: 0.5 });
            const belt = m.plain('#1e293b', { roughness: 0.95 });
            const consoleMat = m.plain('#38bdf8', { roughness: 0.2 });
            const steel = m.plain('#64748b', STEEL);
            p.box(dark, 0.04, w - 0.04, 0, 0.18, 0.15, d - 0.05);
            p.box(belt, 0.12, w - 0.12, 0.18, 0.19, 0.25, d - 0.1);
            p.post(steel, 0.1, 0.35, 0.025, 0.18, h * 0.85);
            p.post(steel, w - 0.1, 0.35, 0.025, 0.18, h * 0.85);
            p.box(steel, 0.08, 0.12, h * 0.68, h * 0.72, 0.35, d * 0.55);
            p.box(
                steel,
                w - 0.12,
                w - 0.08,
                h * 0.68,
                h * 0.72,
                0.35,
                d * 0.55,
            );
            p.box(dark, 0.12, w - 0.12, h * 0.8, h, 0.1, 0.3);
            p.box(consoleMat, 0.25, w - 0.25, h * 0.86, h * 0.96, 0.18, 0.22);
            break;
        }
        case 'solar-panel': {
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
            break;
        }
        case 'urinal': {
            const white = m.plain('#ffffff', PORCELAIN);
            const chrome = m.plain('#c4c8cc', STEEL);
            const bowl = new CylinderGeometry(w * 0.45, w * 0.25, h * 0.7, 24);
            bowl.scale(1, 1, (d * 0.8) / (w * 0.45));
            p.add(bowl, white, w / 2, h * 0.4, d * 0.5);
            p.box(white, 0.02, w - 0.02, h * 0.15, h * 0.85, 0, d * 0.15);
            p.post(chrome, w / 2, d * 0.08, 0.012, h * 0.85, h + 0.15);
            p.box(
                chrome,
                w / 2 - 0.04,
                w / 2 + 0.04,
                h + 0.08,
                h + 0.14,
                0,
                d * 0.12,
            );
            break;
        }
        case 'server-rack': {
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
                p.box(
                    cabinet,
                    0.06,
                    w - 0.06,
                    y,
                    y + 0.02,
                    d - 0.01,
                    d + 0.008,
                );
                p.box(
                    greenLed,
                    0.08,
                    0.1,
                    y + 0.04,
                    y + 0.055,
                    d + 0.006,
                    d + 0.009,
                );
                p.box(
                    blueLed,
                    0.12,
                    0.14,
                    y + 0.04,
                    y + 0.055,
                    d + 0.006,
                    d + 0.009,
                );
            }
            break;
        }
        default:
            p.box(m.plain(paint.colour), 0, w, 0, Math.max(h, 0.01), 0, d);
    }

    return p.group(name);
}
