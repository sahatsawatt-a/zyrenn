import { describe, expect, it } from 'vitest';
import { buildDesign } from '../engine/build';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { MODELLED } from '@/features/circuits/models';
import { SYSTEM_DESIGNS, aboutOf } from '.';
import { RECORDS_BY_ID } from '@/features/circuits/catalogue';

describe("the system's own designs", () => {
    const uses: Record<string, { use?: string; option?: string }> =
        RECORDS_BY_ID;
    // A part's others: those of the same name before the comma
    const familyOf = (name: string) =>
        Object.keys(SYSTEM_DESIGNS).filter(
            (other) =>
                SYSTEM_DESIGNS[other].title.split(', ')[0] ===
                SYSTEM_DESIGNS[name].title.split(', ')[0],
        );

    it.each(Object.keys(SYSTEM_DESIGNS))(
        'says what it is for, and what it does beside its others: %s',
        (name) => {
            const family = familyOf(name);

            expect(family.some((other) => uses[other]?.use)).toBe(true);

            if (family.length > 1) {
                expect(uses[name]?.option).toBeTruthy();
            }
        },
    );

    it('every breadboard part in 3D says what it is for, and nothing else is said', () => {
        expect(
            MODELLED.filter((id) => !uses[id]?.use && !uses[id]?.option),
        ).toEqual([]);
        expect(
            Object.keys(uses).filter(
                (key) => !SYSTEM_DESIGNS[key] && !MODELLED.includes(key),
            ),
        ).toEqual([]);
    });

    it.each(Object.keys(SYSTEM_DESIGNS))(
        'has a name and says what it is: %s',
        (name) => {
            const design = SYSTEM_DESIGNS[name];

            expect(design.title.length).toBeGreaterThan(2);
            expect(aboutOf(design.source).length).toBeGreaterThan(10);
        },
    );

    it.each(Object.keys(SYSTEM_DESIGNS))(
        'reads and builds with nothing wrong: %s',
        async (name) => {
            const read = parseDesign(SYSTEM_DESIGNS[name].source);

            expect(read.problems).toEqual([]);
            const built = await buildDesign(evaluateDesign(read).parts);

            // Words on a part need their font, which only a browser fetches
            expect(
                built.problems.filter(
                    (problem) => !/fonts\/.*\.ttf/.test(problem.message),
                ),
            ).toEqual([]);
            expect(built.solid).not.toBeNull();
        },
    );
});
