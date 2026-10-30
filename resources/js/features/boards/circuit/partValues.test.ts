import { describe, expect, it } from 'vitest';
import {
    partValues,
    steppedValue,
    typedValue,
    valueSteps,
    withValue,
} from './partValues';
import { renderCircuit } from './render';

const motor = 'B1: battery 3V\nM1: motor 15\nB1 -- M1 -- B1\nvalues hidden';

describe("a circuit's values, set by a reader", () => {
    it('reads each part that has a number, with its unit', () => {
        expect(partValues(motor)).toEqual([
            { name: 'B1', label: 'Battery', unit: 'V', value: 3 },
            { name: 'M1', label: 'Motor', unit: 'Ω', value: 15 },
        ]);
        expect(partValues('D1: led red\nD1 -- gnd')).toEqual([]);
    });

    it('steps through the values parts come in', () => {
        expect(steppedValue(220, 'Ω', 1)).toBe(270);
        expect(steppedValue(220, 'Ω', -1)).toBe(180);
        expect(steppedValue(3, 'V', 1)).toBe(3.3);
        expect(steppedValue(9, 'V', -1)).toBe(6);
        // From a value between two, to the next of them
        expect(steppedValue(250, 'Ω', 1)).toBe(270);
        expect(valueSteps('Ω', 250)).toContain(250);
    });

    it('reads a value as typed, its letter for the point too', () => {
        expect(typedValue('2k2')).toBe(2200);
        expect(typedValue('4R7')).toBe(4.7);
        expect(typedValue('330')).toBe(330);
        expect(typedValue('9V')).toBe(9);
        expect(typedValue('lots')).toBeNull();
    });

    it('writes the value into its own line, keeping the rest of it', () => {
        expect(withValue(motor, 'M1', 22, 'Ω')).toContain('M1: motor 22 Ω');
        expect(withValue("R1: 330 @down %% the LED's", 'r1', 4700, 'Ω')).toBe(
            "R1: 4.7 kΩ @down %% the LED's",
        );
        // And it reads back as written
        expect(partValues(withValue(motor, 'B1', 4.5, 'V'))[0].value).toBe(4.5);
    });

    it('marks each part with a number on the drawing, for a click', () => {
        const drawn = renderCircuit(motor, { pickable: true, scale: 1.4 });

        expect(drawn.ok && drawn.svg).toContain('data-part="M1"');
        expect(drawn.ok && drawn.svg).toContain('15 Ω');
    });
});
