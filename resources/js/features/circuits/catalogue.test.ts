import { afterEach, describe, expect, it } from 'vitest';
import { edited } from '@/features/designs/system/edited';
import { SYSTEM_DESIGNS } from '@/features/designs/system';
import {
    BREADBOARD_PARTS,
    MODELLED,
    PARTS,
    RECORDS_BY_ID,
    amountOf,
    familyOf,
    headsFamily,
    limitsFor,
    ratingsOf,
    recordOf,
} from './catalogue';
import { runBench } from './simulate';
import { textOnBreadboard } from './fromDiagram';

// Each part's one record (resources/parts/<name>), read the same by the page,
// Node on the server (collab/ts-loader.mjs) and PHP (App\Support\Board\Parts)
describe('the parts, each kept as one record', () => {
    it('are each in the folder of their name, drawn and in 3D', () => {
        const folders = Object.keys(
            import.meta.glob('../../../parts/*/part.json'),
        ).map((path) => /\/parts\/([^/]+)\//.exec(path)![1]);

        expect(folders.sort()).toEqual(
            Object.keys(RECORDS_BY_ID)
                .map((id) => id.replace(/^system:/, ''))
                .sort(),
        );
        expect(MODELLED).toEqual(Object.keys(PARTS));

        for (const part of BREADBOARD_PARTS) {
            expect(part.art?.(part.value ?? '')).toMatch(/^<svg/);
        }

        for (const id of Object.keys(RECORDS_BY_ID)) {
            if (id.startsWith('system:')) {
                expect(SYSTEM_DESIGNS[id]).toBeDefined();
            }
        }
    });

    it('say what each is rated for, and its limits are amounts', () => {
        for (const id of Object.keys(RECORDS_BY_ID)) {
            expect(ratingsOf(id).length, id).toBeGreaterThan(0);

            for (const limits of [PARTS[id]?.limits, PARTS[id]?.peaks]) {
                for (const written of Object.values(limits ?? {})) {
                    expect(
                        amountOf(written),
                        `${id}: ${written}`,
                    ).not.toBeNull();
                }
            }
        }

        expect(amountOf('20mA')).toBeCloseTo(0.02);
        expect(amountOf('0.25W')).toBeCloseTo(0.25);
        expect(amountOf('9V')).toBe(9);
    });

    it('keep a family together, its first standing for it', () => {
        expect(familyOf('bb_battery_9v').map((each) => each.type)).toEqual([
            '2 × AA, 3 V',
            '4 × AA, 6 V',
            '9 V (PP3)',
            'CR2032 coin cell, 3 V',
        ]);
        expect(headsFamily('bb_battery_2aa')).toBe(true);
        expect(headsFamily('bb_battery_9v')).toBe(false);
        expect(headsFamily('bb_led')).toBe(true);
    });

    it("give a value's own lines and limits: an LED's colour, a resistor's watts", () => {
        const forward = (value: string) =>
            ratingsOf('bb_led', value).find(
                (row) => row.label === 'Forward voltage',
            )?.value;

        expect(forward('blue')).toBe('3.0 to 3.4 V');
        expect(forward('red')).toBe('1.8 to 2.2 V');
        expect(limitsFor('bb_resistor', '220')).toEqual({ power: '0.25W' });
        expect(limitsFor('bb_resistor', '220 1W')).toEqual({ power: '1W' });
        expect(limitsFor('bb_resistor', '220 1/2W')).toEqual({ power: '0.5W' });
    });

    describe('as an admin changed them', () => {
        afterEach(() => {
            edited.value = { version: '', designs: {}, art: {}, data: {} };
        });

        it('stand over the record, each field whole, everywhere they are read', () => {
            edited.value = {
                version: 'v',
                designs: {},
                art: {},
                data: {
                    bb_resistor: {
                        limits: { power: '1W' },
                        ratings: [{ label: 'Power', value: '1 W' }],
                    },
                    // Not a field that may change: left as it is
                    bb_led: { label: 'Lamp' },
                },
            };

            expect(recordOf('bb_resistor')?.limits).toEqual({ power: '1W' });
            expect(ratingsOf('bb_resistor')).toEqual([
                { label: 'Power', value: '1 W' },
            ]);
            expect(recordOf('bb_led')?.label).toBe('LED');

            // The bench holds it to the changed limit: 810 mW is under 1 W
            const { items } = textOnBreadboard(`V1: battery 9V
R1: 100
V1.+ -- R1 -- V1.-`) as { items: Parameters<typeof runBench>[0] };
            const ran = runBench(items, {
                pins: new Map(),
                pressed: new Set(),
                knobs: new Map(),
            });

            expect(ran.warnings).toEqual([]);
        });
    });
});
