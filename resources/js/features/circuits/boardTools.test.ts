import { describe, expect, it } from 'vitest';
import { circuitTool } from './boardTools';

describe('circuitTool', () => {
    it('keeps picking, wires and the parts drawn as they look', () => {
        expect(circuitTool('select')).toBe(true);
        expect(circuitTool('arrow')).toBe(true);
        expect(circuitTool('symbol:bb_resistor')).toBe(true);
        expect(circuitTool('symbol:bb_uno')).toBe(true);
    });

    it("puts away the board's other tools and a schematic's symbols", () => {
        expect(circuitTool('sticky')).toBe(false);
        expect(circuitTool('draw')).toBe(false);
        expect(circuitTool('rect')).toBe(false);
        expect(circuitTool('symbol:resistor')).toBe(false);
    });
});
