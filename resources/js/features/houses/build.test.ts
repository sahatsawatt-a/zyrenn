import { Box3, Mesh, Raycaster, Vector3 } from 'three';
import type { Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { loadManifold } from '@/features/designs/engine/manifold';
import type {
    PlanItem,
    PlanSettings,
    Point,
} from '@/features/floorplans/model';
import { buildHouse, coverWithRectangles, ROOF_THICKNESS } from './build';
import type { HouseModel } from './build';
import { crosses, floorAt, slide } from './walk';

let next = 0;
const base = { x: 0, y: 0, width: 0, height: 0, rotation: 0, text: '' };

const wall = (
    storey: string,
    a: Point,
    b: Point,
    thickness = 20,
): PlanItem => ({
    ...base,
    id: `w${++next}`,
    kind: 'wall',
    plan: { storey, a, b, thickness, exterior: thickness >= 20 },
});

/** Four walls round a box, centre lines on its edges. */
const box = (
    storey: string,
    x: number,
    y: number,
    w: number,
    h: number,
): PlanItem[] => [
    wall(storey, { x, y }, { x: x + w, y }),
    wall(storey, { x: x + w, y }, { x: x + w, y: y + h }),
    wall(storey, { x: x + w, y: y + h }, { x, y: y + h }),
    wall(storey, { x, y: y + h }, { x, y }),
];

const room = (
    storey: string,
    x: number,
    y: number,
    text: string,
    floor: 'wood' | 'carpet' | 'tile',
): PlanItem => ({
    ...base,
    id: `r${++next}`,
    kind: 'room',
    x: x - 20,
    y: y - 10,
    width: 40,
    height: 20,
    text,
    plan: { storey, floor },
});

const furniture = (
    piece: string,
    x: number,
    y: number,
    width: number,
    depth: number,
    height: number,
    rotation = 0,
): PlanItem => ({
    ...base,
    id: `f${++next}`,
    kind: 'furniture',
    x,
    y,
    width,
    height: depth,
    rotation,
    plan: { storey: 'ground', piece, height },
});

const SETTINGS: Partial<PlanSettings> = {
    storeys: [
        { id: 'ground', name: 'Ground floor', elevation: 0, height: 300 },
        { id: 'first', name: 'First floor', elevation: 300, height: 280 },
    ],
    roof: {
        kind: 'hip',
        pitch: 30,
        overhang: 60,
        finish: 'tile',
        along: 'auto',
    },
};

/**
 * A two-storey house, 8 × 5 m on its walls' centre lines: below, a living
 * room and a bedroom with a door between them, a window in the front wall,
 * a stair up from the living room; above, one room.
 */
function plan(): PlanItem[] {
    const ground = box('ground', 0, 0, 800, 500);
    const middle = wall('ground', { x: 400, y: 0 }, { x: 400, y: 500 }, 10);
    const front = ground[0];

    return [
        ...ground,
        middle,
        {
            ...base,
            id: 'door1',
            kind: 'door',
            plan: {
                storey: 'ground',
                wall: middle.id,
                at: 250,
                width: 80,
                height: 200,
                sill: 0,
                style: 'single',
                hinge: 'a',
                side: 'right',
            },
        },
        {
            ...base,
            id: 'window1',
            kind: 'window',
            plan: {
                storey: 'ground',
                wall: front.id,
                at: 200,
                width: 120,
                height: 120,
                sill: 90,
                style: 'sliding',
                hinge: 'a',
                side: 'left',
            },
        },
        room('ground', 200, 150, 'Living', 'wood'),
        room('ground', 600, 250, 'Bedroom', 'carpet'),
        {
            ...base,
            id: 'stair1',
            kind: 'stair',
            x: 50,
            y: 300,
            width: 300,
            height: 100,
            plan: { storey: 'ground' },
        },
        furniture('sofa-3', 100, 100, 210, 90, 85),
        furniture('bed-queen', 550, 150, 152, 198, 50, 90),
        furniture('no-such-piece', 700, 400, 50, 50, 50),
        ...box('first', 0, 0, 800, 500),
        room('first', 400, 150, 'Hall', 'tile'),
    ];
}

const meshesOf = (object: Object3D, test: (mesh: Mesh) => boolean): Mesh[] => {
    const found: Mesh[] = [];
    object.traverse((child) => {
        if (child instanceof Mesh && test(child)) {
            found.push(child);
        }
    });

    return found;
};

/** The area of a mesh's faces turned up, square metres. */
const upArea = (mesh: Mesh): number => {
    const position = mesh.geometry.getAttribute('position');
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    let sum = 0;

    for (let i = 0; i < position.count; i += 3) {
        a.fromBufferAttribute(position, i);
        b.fromBufferAttribute(position, i + 1);
        c.fromBufferAttribute(position, i + 2);
        const n = b.clone().sub(a).cross(c.clone().sub(a));

        if (n.y > 0 && Math.abs(n.y) / n.length() > 0.99) {
            sum += n.length() / 2;
        }
    }

    return sum;
};

const storeyOf = (model: HouseModel, id: string) =>
    model.storeys.find((s) => s.id === id)!.group;

/** What a ray along `direction` from `from` hits first among `meshes`, metres away; Infinity for nothing. */
const hit = (
    meshes: Mesh[],
    from: [number, number, number],
    direction: [number, number, number],
): number => {
    const ray = new Raycaster(
        new Vector3(...from),
        new Vector3(...direction).normalize(),
    );
    const hits = ray.intersectObjects(meshes, false);

    return hits[0]?.distance ?? Infinity;
};

describe('a house raised from its plan', async () => {
    const wasm = await loadManifold();
    const model = buildHouse(wasm, plan(), SETTINGS);
    model.group.updateMatrixWorld(true);
    const groundWalls = meshesOf(
        storeyOf(model, 'ground'),
        (mesh) => mesh.userData.ifc === 'IfcWall',
    );

    it('stands its walls as big as their outside and as tall as their storey', () => {
        const bounds = new Box3();
        groundWalls.forEach((mesh) => bounds.expandByObject(mesh));

        // 8 × 5 m on centre lines, 20 cm walls: 8.2 × 5.2 m outside
        expect(bounds.min.x).toBeCloseTo(-0.1, 3);
        expect(bounds.max.x).toBeCloseTo(8.1, 3);
        expect(bounds.min.z).toBeCloseTo(-0.1, 3);
        expect(bounds.max.z).toBeCloseTo(5.1, 3);
        // From under the floor's finish to just under the floor above
        expect(bounds.min.y).toBeCloseTo(-0.02, 3);
        expect(bounds.max.y).toBeCloseTo(2.995, 3);
        // Each wall its own mesh, named as it goes out
        groundWalls.forEach((mesh) =>
            expect(mesh.name).toBe(`Ground floor / Wall ${mesh.userData.id}`),
        );
        expect(groundWalls).toHaveLength(5);
    });

    it('cuts a door right through its wall, and a window from its sill up', () => {
        // Through the doorway, at hand height, to the far wall; beside it, the wall
        expect(hit(groundWalls, [3.5, 1, 2.5], [1, 0, 0])).toBeCloseTo(
            7.9 - 3.5,
            2,
        );
        expect(hit(groundWalls, [3.5, 1, 1.5], [1, 0, 0])).toBeCloseTo(0.45, 2);
        // Over the door's head the wall goes on
        expect(hit(groundWalls, [3.5, 2.3, 2.5], [1, 0, 0])).toBeCloseTo(
            0.45,
            2,
        );
        // The window: through it at 1.5 m, wall under its sill
        // ...through it to the wall across the room
        expect(hit(groundWalls, [2, 1.5, -1], [0, 0, 1])).toBeCloseTo(
            1 + 4.9,
            2,
        );
        expect(hit(groundWalls, [2, 0.5, -1], [0, 0, 1])).toBeCloseTo(0.9, 2);
    });

    it('lays a floor in each room as big as the room', () => {
        const floors = meshesOf(
            storeyOf(model, 'ground'),
            (mesh) => !!mesh.userData.floor,
        );
        const areas = floors.map(upArea).sort((a, b) => a - b);

        // Each 3.85 × 4.8 m between the walls' faces
        expect(areas).toHaveLength(2);
        expect(areas[0]).toBeCloseTo(3.85 * 4.8, 2);
        expect(areas[1]).toBeCloseTo(3.85 * 4.8, 2);
        expect(
            model.rooms
                .filter((r) => r.storey === 'ground')
                .map((r) => r.name)
                .sort(),
        ).toEqual(['Bedroom', 'Living']);

        // Upstairs: 7.8 × 4.8 m, less the stair's 3 × 1 m hole
        const upstairs = meshesOf(
            storeyOf(model, 'first'),
            (mesh) => !!mesh.userData.floor,
        );
        expect(upstairs).toHaveLength(1);
        expect(upArea(upstairs[0])).toBeCloseTo(7.8 * 4.8 - 3, 2);
    });

    it('roofs the top storey with a hip as high as its pitch over half its span', () => {
        const roofs = meshesOf(
            model.group,
            (mesh) => mesh.userData.ifc === 'IfcRoof',
        );
        // The storey below is all under the one above: no roof of its own
        expect(roofs).toHaveLength(1);
        expect(roofs[0].userData.storey).toBe('first');
        const bounds = new Box3().setFromObject(roofs[0]);
        const wallTop = 3 + 2.8;
        const halfSpan = 5.2 / 2;
        const slope = Math.tan((30 * Math.PI) / 180);

        expect(bounds.max.y).toBeCloseTo(
            wallTop + halfSpan * slope + ROOF_THICKNESS / 100,
            2,
        );
        // Its eaves 60 cm out, lower by as much as the slope falls there
        expect(bounds.min.y).toBeCloseTo(wallTop - 0.6 * slope, 2);
        expect(bounds.min.x).toBeCloseTo(-0.7, 2);
        expect(bounds.max.x).toBeCloseTo(8.7, 2);
    });

    it('climbs the stair in risers under 18 cm to the floor above', () => {
        expect(model.stairs).toHaveLength(1);
        const [stair] = model.stairs;
        expect(stair.risers).toBe(17);
        expect(stair.toY).toBeCloseTo(3, 5);
        expect(stair.to).toBe('first');

        const steps = meshesOf(
            storeyOf(model, 'ground'),
            (mesh) =>
                mesh.userData.ifc === 'IfcStair' ||
                mesh.parent?.parent?.userData.ifc === 'IfcStair',
        ).filter(
            (mesh) =>
                !Array.isArray(mesh.material) && mesh.material.name === 'wood',
        );
        expect(steps).toHaveLength(1);
        const tops = new Set<number>();
        const position = steps[0].geometry.getAttribute('position');

        for (let i = 0; i < position.count; i++) {
            tops.add(Math.round(position.getY(i) * 1000));
        }

        // The floor and each step's top
        expect(tops.size).toBe(18);
        expect(new Box3().setFromObject(steps[0]).max.y).toBeCloseTo(3, 3);

        // Halfway up, the walker is halfway up and on the floor above
        const halfway = { x: 0.5 + 1.6, y: 3.5 };
        const there = floorAt(model, 'ground', halfway);
        expect(there.y).toBeCloseTo(1.6, 2);
        expect(there.storey).toBe('first');
        expect(floorAt(model, 'ground', { x: 0.6, y: 3.5 }).storey).toBe(
            'ground',
        );
    });

    it('leaves the doorway open to the walker and the window shut', () => {
        const walls = model.colliders('ground');
        const through = (a: Point, b: Point) =>
            walls.some((segment) => crosses(segment, [a, b]));

        expect(through({ x: 3.7, y: 2.5 }, { x: 4.3, y: 2.5 })).toBe(false);
        expect(through({ x: 3.7, y: 1.5 }, { x: 4.3, y: 1.5 })).toBe(true);
        expect(through({ x: 2, y: 0.3 }, { x: 2, y: -0.4 })).toBe(true);

        // Walking at the front wall stops a walker's width short of its face
        const stopped = slide({ x: 2, y: 1.5 }, { x: 2, y: -1 }, walls);
        expect(stopped.y).toBeCloseTo(0.1 + 0.25, 2);
        // Walking through the doorway gets through
        const passed = slide({ x: 3.5, y: 2.5 }, { x: 4.6, y: 2.5 }, walls);
        expect(passed.x).toBeCloseTo(4.6, 2);
    });

    it('hangs the door to swing open and fits the furniture where it stands', () => {
        expect(model.doors).toHaveLength(1);
        const [door] = model.doors;
        expect(door.centre.x).toBeCloseTo(4, 5);
        expect(door.centre.y).toBeCloseTo(2.5, 5);
        door.open(1);
        expect(door.amount).toBe(1);

        const pieces = model.storeys[0].group.children.filter((child) =>
            /^IfcFurniture|IfcFurnishingElement$/.test(
                child.userData.ifc ?? '',
            ),
        );
        expect(pieces.map((piece) => piece.name)).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/^Ground floor \/ Sofa, 3 seats f\d+$/),
                expect.stringMatching(/no-such-piece/),
            ]),
        );
        // The bed turned a quarter: its box runs down the plan from its corner
        const bed = model.storeys[0].group.children.find((child) =>
            child.name.includes('Bed, 5 ft'),
        )!;
        const bounds = new Box3().setFromObject(bed);
        expect(bounds.max.x).toBeCloseTo(5.5, 1);
        expect(bounds.min.x).toBeGreaterThan(5.5 - 2.0);
        expect(bounds.max.z).toBeGreaterThan(1.5 + 1.4);
    });

    it('covers an L with two rectangles that overlap at its corner', () => {
        const rects = coverWithRectangles([
            [
                { x: 0, y: 0 },
                { x: 600, y: 0 },
                { x: 600, y: 300 },
                { x: 300, y: 300 },
                { x: 300, y: 700 },
                { x: 0, y: 700 },
            ],
        ]);

        expect(rects).toHaveLength(2);
        expect(rects).toEqual(
            expect.arrayContaining([
                { x0: 0, x1: 600, y0: 0, y1: 300 },
                { x0: 0, x1: 300, y0: 0, y1: 700 },
            ]),
        );
    });
});

/** Walls round a closed run of corners, one storey. */
const ring = (corners: Point[]): PlanItem[] =>
    corners.map((a, i) => wall('ground', a, corners[(i + 1) % corners.length]));

const L_SHAPE: Point[] = [
    { x: 0, y: 0 },
    { x: 600, y: 0 },
    { x: 600, y: 300 },
    { x: 300, y: 300 },
    { x: 300, y: 700 },
    { x: 0, y: 700 },
];

describe('roofs of each kind, over any shape', async () => {
    const wasm = await loadManifold();
    const roofed = (
        items: PlanItem[],
        roof: Partial<PlanSettings['roof']>,
        walls?: PlanSettings['walls'],
    ) => {
        const model = buildHouse(wasm, items, {
            storeys: [
                {
                    id: 'ground',
                    name: 'Ground floor',
                    elevation: 0,
                    height: 280,
                },
            ],
            roof: {
                kind: 'hip',
                pitch: 30,
                overhang: 60,
                finish: 'tile',
                along: 'auto',
                ...roof,
            },
            ...(walls ? { walls } : {}),
        });
        model.group.updateMatrixWorld(true);

        return {
            model,
            roof: meshesOf(
                model.group,
                (mesh) => mesh.userData.ifc === 'IfcRoof',
            ),
            gables: meshesOf(model.group, (mesh) =>
                mesh.name.endsWith('Gable walls'),
            ),
        };
    };
    const slope = Math.tan((30 * Math.PI) / 180);

    it.each(['hip', 'gable', 'shed', 'flat'] as const)(
        'roofs an L with a %s roof out to its eaves',
        (kind) => {
            const { roof, gables } = roofed(ring(L_SHAPE), { kind });

            expect(roof).toHaveLength(1);
            const bounds = new Box3().setFromObject(roof[0]);
            // 6.2 × 7.2 m outside, 60 cm eaves all round
            expect(bounds.min.x).toBeCloseTo(-0.7, 2);
            expect(bounds.max.x).toBeCloseTo(6.7, 2);
            expect(bounds.max.z).toBeCloseTo(7.7, 2);
            expect(gables).toHaveLength(
                kind === 'gable' || kind === 'shed' ? 1 : 0,
            );

            if (kind === 'flat') {
                // Its slab and a parapet round it
                expect(bounds.max.y).toBeCloseTo(2.8 + 0.2 + 0.3, 3);
            } else if (kind !== 'shed') {
                // Each wing's ridge over its own middle: the wider wing's 3.2 m
                expect(bounds.max.y).toBeCloseTo(2.8 + 1.6 * slope + 0.12, 2);
            }
        },
    );

    it('builds no roof when the plan says none', () => {
        expect(roofed(ring(L_SHAPE), { kind: 'none' }).roof).toHaveLength(0);
    });

    it('turns its roof with a house drawn askew', () => {
        const turn = (p: Point): Point => {
            const a = (30 * Math.PI) / 180;

            return {
                x: p.x * Math.cos(a) - p.y * Math.sin(a),
                y: p.x * Math.sin(a) + p.y * Math.cos(a),
            };
        };
        const corners = [
            { x: 0, y: 0 },
            { x: 800, y: 0 },
            { x: 800, y: 500 },
            { x: 0, y: 500 },
        ].map(turn);
        const { roof } = roofed(ring(corners), { kind: 'hip' });
        const bounds = new Box3().setFromObject(roof[0]);

        // As high as a square-on one: half its 5.2 m span up the pitch
        expect(bounds.max.y).toBeCloseTo(2.8 + 2.6 * slope + 0.12, 2);
    });

    it('roofs a house with no square corners over its bounds, cut back to its eaves', () => {
        const { roof } = roofed(
            ring([
                { x: 0, y: 0 },
                { x: 600, y: 0 },
                { x: 300, y: 500 },
            ]),
            { kind: 'hip' },
        );

        expect(roof).toHaveLength(1);
        const bounds = new Box3().setFromObject(roof[0]);
        expect(bounds.min.y).toBeGreaterThan(2.8 - 0.6 * slope - 0.01);
        // Its eaves follow the walls: nothing of the bounds' corners by the apex
        const position = roof[0].geometry.getAttribute('position');

        for (let i = 0; i < position.count; i++) {
            if (position.getZ(i) > 5) {
                expect(Math.abs(position.getX(i) - 3)).toBeLessThan(1.2);
            }
        }

        // ...and the apex's sharp corner mitred no further than the joining allows
        expect(bounds.max.z).toBeLessThan(5.2 + 0.6 / Math.sin(Math.atan(0.6)));
    });

    it('finishes a wall inside as its room says and outside as the house is', () => {
        const items = [
            ...ring(L_SHAPE),
            {
                ...room('ground', 150, 150, 'Bathroom', 'tile'),
                plan: { storey: 'ground', floor: 'tile', walls: 'tile' },
            } as PlanItem,
        ];
        const { model } = roofed(
            items,
            { kind: 'none' },
            { outside: 'brick', inside: 'paint', colour: '#ffffff' },
        );
        const front = meshesOf(
            model.group,
            (mesh) => mesh.userData.ifc === 'IfcWall',
        )[0];
        const names = [front.material].flat().map((material) => material.name);

        expect(names).toEqual(expect.arrayContaining(['brick', 'tile']));
        expect(model.rooms[0].name).toBe('Bathroom');
    });
});

describe('a curved roof, as a warehouse has', async () => {
    const wasm = await loadManifold();
    const { SAMPLES, sampleItems } =
        await import('@/features/floorplans/samples');
    const sample = SAMPLES.find((one) => one.id === 'warehouse')!;
    const { settings, items } = sampleItems(sample);
    const model = buildHouse(wasm, items, settings);
    model.group.updateMatrixWorld(true);

    it('arcs over the 30 m span, 1.5 m past the walls, rising as its pitch says', () => {
        const [roof] = meshesOf(
            model.group,
            (mesh) => mesh.userData.ifc === 'IfcRoof',
        );
        const bounds = new Box3().setFromObject(roof);
        // Walls 0.2 thick on centre lines 30 × 50 m: outer faces at -0.1 and 30.1
        expect(bounds.min.x).toBeCloseTo(-0.1 - 1.5, 1);
        expect(bounds.max.x).toBeCloseTo(30.1 + 1.5, 1);
        expect(bounds.max.z - bounds.min.z).toBeCloseTo(50.2 + 3, 1);
        // A circle leaving the wall tops (8 m) at 15°, over 30.2 m
        const radius = 30.2 / 2 / Math.sin((15 * Math.PI) / 180);
        const rise = radius * (1 - Math.cos((15 * Math.PI) / 180));
        expect(bounds.max.y).toBeCloseTo(8 + rise + ROOF_THICKNESS / 100, 1);
        // The eaves come down past the wall tops
        expect(bounds.min.y).toBeLessThan(8);
    });

    it('stands its floor 20 cm above the ground, its slab filling it', () => {
        expect(model.groundY).toBeCloseTo(-0.2, 3);
        const [slab] = meshesOf(
            model.group,
            (mesh) => mesh.userData.ifc === 'IfcSlab',
        );
        const bounds = new Box3().setFromObject(slab);
        // Into the ground a little, up to under the floor's finish
        expect(bounds.min.y).toBeCloseTo(-0.25, 2);
        expect(bounds.max.y).toBeCloseTo(-0.02, 2);
    });

    it('clads what is over its walls in metal sheet, and shows its columns inside', () => {
        const [ends] = meshesOf(model.group, (mesh) =>
            mesh.name.endsWith('Gable walls'),
        );
        expect((ends.material as { name: string }).name).toContain('metal');

        // Nothing stands out of the front wall's outside face (z 0.1), but
        // its columns stand 10 cm past its inside face (z -0.1), at -0.2
        const walls = meshesOf(
            model.group,
            (mesh) =>
                mesh.userData.ifc === 'IfcWall' &&
                !mesh.name.endsWith('Gable walls'),
        );
        const zs = walls.flatMap((wall) => {
            const position = wall.geometry.getAttribute('position');

            return Array.from({ length: position.count }, (_, k) =>
                position.getZ(k),
            );
        });
        expect(Math.max(...zs)).toBeCloseTo(0.1, 3);
        expect(zs.some((z) => Math.abs(z + 0.2) < 1e-3)).toBe(true);
    });

    it('closes its two ends with curved walls up to the roof', () => {
        const ends = meshesOf(model.group, (mesh) =>
            mesh.name.endsWith('Gable walls'),
        );
        expect(ends).toHaveLength(1);
        const bounds = new Box3().setFromObject(ends[0]);
        expect(bounds.min.y).toBeCloseTo(8, 1);
        expect(bounds.max.y).toBeGreaterThan(9.5);
    });
});

describe('a gallery open to the hall below', async () => {
    const wasm = await loadManifold();
    // An 8 × 5 m hall; above it a railing halfway across, the west half open to below
    const rail = wall('first', { x: 400, y: 0 }, { x: 400, y: 500 }, 5);
    const items: PlanItem[] = [
        ...box('ground', 0, 0, 800, 500),
        room('ground', 400, 250, 'Hall', 'tile'),
        ...box('first', 0, 0, 800, 500),
        {
            ...rail,
            plan: { ...(rail.plan as object), height: 110 },
        } as PlanItem,
        {
            ...room('first', 200, 250, 'Void', 'tile'),
            plan: { storey: 'first', floor: 'tile', void: true },
        },
        room('first', 600, 250, 'Gallery', 'tile'),
    ];
    const model = buildHouse(wasm, items, SETTINGS);
    model.group.updateMatrixWorld(true);
    const all = meshesOf(model.group, () => true);

    it('lays no floor and no slab where it is open, so the hall rises through', () => {
        const floors = meshesOf(
            storeyOf(model, 'first'),
            (mesh) => !!mesh.userData.floor,
        );
        expect(floors).toHaveLength(1);
        // The gallery alone: from the railing's face (4.025) to the wall's (7.9)
        expect(upArea(floors[0])).toBeCloseTo(3.875 * 4.8, 2);

        // Looking up from the hall: under the gallery its ceiling, under
        // the void nothing until the roof
        expect(hit(all, [6, 1.5, 2.5], [0, 1, 0])).toBeLessThan(1.6);
        expect(hit(all, [2, 1.5, 2.5], [0, 1, 0])).toBeGreaterThan(3.5);
    });
});

describe('an office with a ceiling of its own, inside a hall', async () => {
    const wasm = await loadManifold();
    // A 8 × 5 m hall open to its roof, a 4 × 5 m office in it with a 2.6 m ceiling
    const items: PlanItem[] = [
        ...box('ground', 0, 0, 800, 500),
        wall('ground', { x: 400, y: 0 }, { x: 400, y: 500 }, 10),
        {
            ...room('ground', 600, 250, 'Hall', 'tile'),
            plan: { storey: 'ground', floor: 'tile', open: true },
        },
        {
            ...room('ground', 200, 250, 'Office', 'tile'),
            plan: { storey: 'ground', floor: 'tile', ceiling: 260 },
        },
    ];
    const model = buildHouse(wasm, items, {
        ...SETTINGS,
        storeys: [
            { id: 'ground', name: 'Ground floor', elevation: 0, height: 500 },
        ],
    });
    model.group.updateMatrixWorld(true);
    const ceilings = meshesOf(model.group, (mesh) => !!mesh.userData.ceiling);

    it('lids the office, seen from above too, and leaves the hall open', () => {
        expect(ceilings.map((mesh) => mesh.name)).toEqual([
            'Ground floor / Ceiling Office',
        ]);
        const bounds = new Box3().setFromObject(ceilings[0]);
        expect(bounds.min.y).toBeCloseTo(2.6, 3);
        expect(bounds.max.y).toBeCloseTo(2.7, 3);
        // From above, looking down into the office, the lid is there
        expect(hit(ceilings, [2, 4, 2.5], [0, -1, 0])).toBeCloseTo(4 - 2.7, 3);
        expect(upArea(ceilings[0])).toBeGreaterThan(3.8 * 4.8);
    });
});

describe('a goods lift up through the floor above', async () => {
    const wasm = await loadManifold();
    // An 8 × 5 m hall, a 2 × 2 m lift in its corner 5.3 m tall, a floor above at 3 m
    const items: PlanItem[] = [
        ...box('ground', 0, 0, 800, 500),
        room('ground', 400, 250, 'Hall', 'tile'),
        ...box('first', 0, 0, 800, 500),
        room('first', 400, 250, 'Landing', 'tile'),
        {
            ...base,
            id: 'lift',
            kind: 'furniture',
            x: 100,
            y: 100,
            width: 200,
            height: 200,
            plan: { storey: 'ground', piece: 'goods-lift', height: 530 },
        },
    ];
    const model = buildHouse(wasm, items, SETTINGS);
    model.group.updateMatrixWorld(true);

    it('leaves its shaft open through the floor above, and walls the walker off it', () => {
        const [floor] = meshesOf(
            storeyOf(model, 'first'),
            (mesh) => !!mesh.userData.floor,
        );
        expect(upArea(floor)).toBeCloseTo(7.8 * 4.8 - 2 * 2, 2);
        // Looking up its shaft from its car: nothing until its own top
        const lift = meshesOf(
            model.group,
            (mesh) => mesh.parent?.name.includes('lift') ?? false,
        );
        const others = meshesOf(model.group, () => true).filter(
            (mesh) => !lift.includes(mesh),
        );
        expect(hit(others, [2, 1, 2], [0, 1, 0])).toBeGreaterThan(4);
        expect(model.colliders('first').length).toBeGreaterThan(
            model.colliders('ground').length,
        );
    });
});

describe('a storage unit closed over at its walls\u2019 height', async () => {
    const wasm = await loadManifold();
    // An 8 m hall, a 3 × 3 m unit of 3 m walls standing in it
    const unitWalls = box('ground', 200, 200, 300, 300).map(
        (one) =>
            ({
                ...one,
                plan: {
                    ...(one.plan as object),
                    thickness: 10,
                    exterior: false,
                    height: 300,
                },
            }) as PlanItem,
    );
    const hall = (kind?: 'concrete'): PlanItem[] => [
        ...box('ground', 0, 0, 800, 800),
        room('ground', 100, 100, 'Hall', 'tile'),
        ...unitWalls,
        {
            ...room('ground', 350, 350, 'A01', 'tile'),
            plan: {
                storey: 'ground',
                floor: 'concrete',
                use: 'storage',
                ...(kind ? { ceilingKind: kind } : {}),
            },
        },
    ];
    const settings = {
        ...SETTINGS,
        storeys: [
            { id: 'ground', name: 'Ground floor', elevation: 0, height: 800 },
        ],
    };
    const lidOf = (items: PlanItem[]) => {
        const model = buildHouse(wasm, items, settings);
        model.group.updateMatrixWorld(true);

        return {
            model,
            lid: meshesOf(
                model.group,
                (mesh) => mesh.name === 'Ground floor / Ceiling A01',
            )[0],
        };
    };

    it('is meshed over on its walls, with nothing said of its ceiling', () => {
        const { lid } = lidOf(hall());
        expect((lid.material as { name: string }).name).toBe('wire mesh');
        expect(lid.castShadow).toBe(false);
        expect(new Box3().setFromObject(lid).min.y).toBeCloseTo(3, 3);
    });

    it('is a concrete slab, with a light of its own, when it says so', () => {
        const { model, lid } = lidOf(hall('concrete'));
        expect((lid.material as { name: string }).name).toBe('concrete');
        expect(new Box3().setFromObject(lid).min.y).toBeCloseTo(3, 3);
        expect(
            meshesOf(
                model.group,
                (mesh) => mesh.parent?.name === 'Ground floor / Light A01',
            ),
        ).not.toHaveLength(0);
    });
});
