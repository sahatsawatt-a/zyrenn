import { describe, expect, it } from 'vitest';
import { buildDesign } from '@/features/designs/engine/build';
import type { MeshData } from '@/features/designs/engine/build';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { BREADBOARD_PARTS } from './parts';
import { MODEL_COPIES, MODELLED, modelOf } from './models';

const buildModel = async (source: string) =>
    buildDesign(evaluateDesign(parseDesign(source), {}, MODEL_COPIES).parts);

/** Where a part's mesh lies. */
const boxOf = (mesh: MeshData) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];

    for (let i = 0; i < mesh.positions.length; i += 3) {
        for (const axis of [0, 1, 2]) {
            min[axis] = Math.min(min[axis], mesh.positions[i + axis]);
            max[axis] = Math.max(max[axis], mesh.positions[i + axis]);
        }
    }

    return { min, max };
};

describe("each breadboard part's 3D design", () => {
    it('is there for every part', () => {
        expect(BREADBOARD_PARTS.map((part) => part.id).sort()).toEqual(
            [...MODELLED].sort(),
        );
    });

    it.each(MODELLED)('reads and works out with nothing wrong: %s', (id) => {
        const part = BREADBOARD_PARTS.find((each) => each.id === id)!;
        const read = parseDesign(modelOf(id, part.value ?? '')!);

        expect(read.problems).toEqual([]);
        const worked = evaluateDesign(read, {}, MODEL_COPIES);

        expect(worked.problems ?? []).toEqual([]);
        expect(worked.parts.length).toBeGreaterThan(0);
    });

    it.each(MODELLED)('builds whole: %s', async (id) => {
        const part = BREADBOARD_PARTS.find((each) => each.id === id)!;
        const built = await buildModel(modelOf(id, part.value ?? '')!);

        // Words on a part need their font, which only a browser fetches
        expect(
            built.problems.filter(
                (problem) => !/fonts\/.*\.ttf/.test(problem.message),
            ),
        ).toEqual([]);
        expect(built.solid).not.toBeNull();
    });

    // A row of copies is centred on where it is put: each row lies on what
    // it belongs to, not half a row off it
    it.each([
        ['bb_battery_2aa', 'cells', 'holder'],
        ['bb_battery_4aa', 'cells', 'holder'],
        ['bb_l298n', 'fins', 'heatsink'],
        ['bb_l298n', 'screws', 'motor_terminal'],
        ['bb_l298n', 'capacitors', 'pcb'],
        ['bb_pir', 'knobs', 'pcb'],
        ['bb_pir', 'pins', 'header'],
        ['bb_pir', 'chip_legs', 'pcb'],
        ['bb_ldr', 'track', 'disc'],
        ['bb_ldr', 'fingers_left', 'disc'],
    ])('%s: its %s lie within its %s, across', async (id, row, on) => {
        const built = await buildModel(modelOf(id, '')!);
        const [rowBox, onBox] = [
            boxOf(built.parts[row]),
            boxOf(built.parts[on]),
        ];

        expect(rowBox.min[0]).toBeGreaterThanOrEqual(onBox.min[0] - 0.01);
        expect(rowBox.max[0]).toBeLessThanOrEqual(onBox.max[0] + 0.01);
        expect(rowBox.min[1]).toBeGreaterThanOrEqual(onBox.min[1] - 0.01);
        expect(rowBox.max[1]).toBeLessThanOrEqual(onBox.max[1] + 0.01);
    });

    it("lays a pack's cells with their + ends at its leads", async () => {
        const built = await buildModel(modelOf('bb_battery_2aa', '')!);
        const cells = boxOf(built.parts.cells);

        // Inside the holder end to end, and up off its floor
        expect(cells.min[1]).toBeCloseTo(-25.25, 1);
        expect(cells.max[1]).toBeCloseTo(25.25, 1);
        expect(cells.min[2]).toBeGreaterThan(2);
    });

    it('bands a resistor as its value says', () => {
        expect(modelOf('bb_resistor', '470')).not.toEqual(
            modelOf('bb_resistor', '220'),
        );
    });
});
