import { expect, it } from 'vitest';
import { buildDesign } from '@/features/designs/engine/build';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { SAMPLES } from './samples';

// Every robot example builds whole (#166): each of its parts, the Parts
// library's included, made with nothing wrong. (A part's printed brand needs
// the page's fonts, which a test hasn't: that alone is let by.)
it('every robot example builds with nothing wrong in any part', async () => {
    const wrong: string[] = [];

    for (const sample of SAMPLES) {
        const built = await buildDesign(
            evaluateDesign(parseDesign(sample.source)).parts,
            1,
            {},
        );

        wrong.push(
            ...(built.problems ?? [])
                .filter((problem) => !/KaTeX/.test(problem.message))
                .map(
                    (problem) =>
                        `${sample.key}, line ${problem.line}: ${problem.message}`,
                ),
        );
    }

    expect(wrong).toEqual([]);
}, 300000);
