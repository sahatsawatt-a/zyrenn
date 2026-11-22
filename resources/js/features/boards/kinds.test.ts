import { describe, expect, it } from 'vitest';
import { KINDS, kindOf } from './kinds';
import { SYMBOL_GROUPS } from './circuit/symbolLibrary';
import type { Tool } from './model/items';

const part = SYMBOL_GROUPS.flatMap((group) => group.symbols).find(
    (symbol) => !symbol.real,
)!;
const breadboardPart = SYMBOL_GROUPS.flatMap((group) => group.symbols).find(
    (symbol) => symbol.real,
)!;
const drawn = `symbol:${part.id}` as Tool;
const real = `symbol:${breadboardPart.id}` as Tool;

describe('what each kind of board offers', () => {
    it('leaves the general board everything', () => {
        for (const tool of ['sticky', 'frame', 'math', drawn, real] as Tool[]) {
            expect(KINDS.board.offers(tool)).toBe(true);
        }
    });

    it('gives a presentation slides and no parts of a circuit', () => {
        expect(KINDS.presentation.slides).toBe(true);
        expect(KINDS.presentation.offers('frame')).toBe(true);
        expect(KINDS.presentation.offers(drawn)).toBe(false);
        expect(KINDS.presentation.offers(real)).toBe(false);
    });

    it('gives a laser drawing only what a laser can follow', () => {
        for (const tool of [
            'sticky',
            'arrow',
            'frame',
            'math',
            drawn,
        ] as Tool[]) {
            expect(KINDS.cad.offers(tool)).toBe(false);
        }

        for (const tool of ['select', 'rect', 'text', 'path'] as Tool[]) {
            expect(KINDS.cad.offers(tool)).toBe(true);
        }

        expect(KINDS.cad.slides).toBe(false);
        expect(KINDS.cad.videos).toBe(false);
    });

    it('gives a circuit its parts and its wires', () => {
        expect(KINDS.circuit.offers('select')).toBe(true);
        expect(KINDS.circuit.offers('arrow')).toBe(true);
        expect(KINDS.circuit.offers(real)).toBe(true);
        expect(KINDS.circuit.offers(drawn)).toBe(false);
        expect(KINDS.circuit.offers('sticky')).toBe(false);
    });

    it('presents only what is made to be presented', () => {
        expect(KINDS.prototype.slides).toBe(false);
        expect(KINDS.circuit.slides).toBe(false);
    });

    it('can always pick', () => {
        for (const kind of Object.values(KINDS)) {
            expect(kind.offers('select')).toBe(true);
        }
    });
});

describe('kindOf', () => {
    it('reads what a page was given', () => {
        expect(kindOf({})).toBe('board');
        expect(kindOf({ kind: 'presentation' })).toBe('presentation');
        expect(kindOf({ circuit: true })).toBe('circuit');
        expect(kindOf({ cad: { width: 1 } })).toBe('cad');
        expect(kindOf({ prototype: { device: 'phone' } })).toBe('prototype');
    });

    it('gives a floor plan words, notes and pictures to trace, and no parts or slides', () => {
        expect(kindOf({ kind: 'floor_plan' })).toBe('floor_plan');
        expect(kindOf({ plan: {} })).toBe('floor_plan');
        expect(KINDS.floor_plan.slides).toBe(false);
        expect(KINDS.floor_plan.pictures).toBe(true);
        expect(KINDS.floor_plan.offers('text')).toBe(true);
        expect(KINDS.floor_plan.offers('frame')).toBe(false);
        expect(KINDS.floor_plan.offers('sticky')).toBe(false);
        expect(KINDS.floor_plan.offers('draw')).toBe(false);
        expect(KINDS.floor_plan.offers(drawn)).toBe(false);
    });
});
