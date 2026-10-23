import { describe, expect, it } from 'vitest';
import { textOnBreadboard } from './fromDiagram';
import { checkAgainst, diagramKept, guideSteps } from './guide';

const LAMP = `V1: battery 9V
R1: 470
D1: led red
V1 -- R1 -- D1 -- V1`;

const built = (source: string) => {
    const answer = textOnBreadboard(source);

    if (answer.error !== undefined) {
        throw new Error(answer.error);
    }

    return answer.items;
};

describe('a wiring guide', () => {
    it('builds it as at a bench: the board, the parts, the wires, the battery last', () => {
        const steps = guideSteps(built(LAMP)).map((step) => step.text);
        const at = (words: string) =>
            steps.findIndex((step) => step.includes(words));

        expect(steps[0]).toMatch(/^Start with a half breadboard/);
        expect(steps.find((step) => step.startsWith('Push D1'))).toMatch(
            /its long leg \(\+\) in [a-j]\d+, its short leg in [a-j]\d+/,
        );
        // Every part before any wire, and the battery after the look over
        expect(at('Push R1')).toBeLessThan(at('Wire'));
        expect(at('Before the battery')).toBeLessThan(at("V1's + lead"));
        expect(at('Before the battery')).toBeLessThan(at("V1's − lead"));
        expect(steps.at(-1)).toMatch(/^Wire V1's/);
    });

    it('lights up the holes each part goes in', () => {
        const step = guideSteps(built(LAMP)).find((each) =>
            each.text.startsWith('Push R1'),
        )!;

        expect(step.items).toEqual(['r1']);
        expect(step.holes).toHaveLength(2);
        expect(step.text).toContain(step.holes[0]);
    });
});

describe('a breadboard checked against its diagram', () => {
    it('keeps the diagram it was built from, and agrees with it', () => {
        const items = built(LAMP);

        expect(diagramKept(items)).toBe(LAMP);
        expect(checkAgainst(items, LAMP)).toEqual({
            ok: true,
            differences: [],
        });
    });

    it('says what is joined wrong, by what each leg is', () => {
        // The LED one column along: its legs no longer meet R1 and V1's −
        const moved = built(LAMP).map((item) =>
            item.id === 'd1' ? { ...item, x: item.x + 40 } : item,
        );
        const checked = checkAgainst(moved, LAMP);

        expect(checked).toMatchObject({ ok: false });
        expect('differences' in checked && checked.differences).toContain(
            "R1's leg 2 and D1's long leg (+) should be joined, and aren't.",
        );
    });

    it('says what is missing', () => {
        const checked = checkAgainst(
            built(LAMP).filter((item) => item.id !== 'r1'),
            LAMP,
        );

        expect('differences' in checked && checked.differences).toContain(
            "R1 isn't on the board yet.",
        );
    });

    it('says what is joined that should not be', () => {
        // R1's other leg put in D1's cathode's column: a short past the LED
        const items = built(LAMP);
        const led = items.find((item) => item.id === 'd1')!;
        const resistor = items.find((item) => item.id === 'r1')!;
        const shorted = items.map((item) =>
            item.id === 'r1'
                ? { ...item, x: led.x + 40 - 80, y: resistor.y }
                : item,
        );
        const checked = checkAgainst(shorted, LAMP);

        expect(checked).toMatchObject({ ok: false });
    });
});
