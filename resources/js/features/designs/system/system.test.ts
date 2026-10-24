import { describe, expect, it } from 'vitest';
import { buildDesign } from '../engine/build';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { SYSTEM_DESIGNS, aboutOf } from '.';

describe("the system's own designs", () => {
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
