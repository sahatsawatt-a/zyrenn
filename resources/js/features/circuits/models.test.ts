import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { BREADBOARD_PARTS } from './parts';
import { MODEL_COPIES, MODELLED, modelOf } from './models';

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
        expect(worked.parts.length).toBeGreaterThan(1);
    });

    it('bands a resistor as its value says', () => {
        expect(modelOf('bb_resistor', '470')).not.toEqual(
            modelOf('bb_resistor', '220'),
        );
    });
});
