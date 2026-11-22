import { describe, expect, it } from 'vitest';
import { checkStorey } from './checks';
import type { Furniture, Opening, PlanSettings, Wall } from './model';
import { PLAN_DEFAULTS } from './model';

const base = { x: 0, y: 0, width: 0, height: 0, rotation: 0, text: '' };
const front: Wall = {
    ...base,
    id: 'front',
    kind: 'wall',
    plan: {
        storey: 'ground',
        a: { x: 0, y: 0 },
        b: { x: 1000, y: 0 },
        thickness: 20,
        exterior: true,
    },
} as Wall;
const door: Opening = {
    ...base,
    id: 'door',
    kind: 'door',
    plan: {
        storey: 'ground',
        wall: 'front',
        at: 500,
        width: 180,
        height: 210,
        sill: 0,
        style: 'double-sliding',
        hinge: 'a',
        side: 'left',
    },
} as Opening;
const settings: PlanSettings = { ...PLAN_DEFAULTS, raised: 60 };
const raisedHints = (furniture: Furniture[]) =>
    checkStorey(
        settings,
        PLAN_DEFAULTS.storeys[0].id,
        [],
        new Map([['front', front]]),
        [door],
        [],
        furniture,
    ).filter((one) => one.text.includes('above the ground'));

describe('a floor raised off the ground', () => {
    it('asks for steps or a ramp at a door out, until there are some', () => {
        expect(raisedHints([]).map((one) => one.id)).toEqual(['door']);
        // Steps 3 m wide against the wall's outside face, in front of the door
        const steps = {
            ...base,
            id: 'steps',
            kind: 'furniture',
            x: 350,
            y: 10,
            width: 300,
            height: 220,
            plan: { storey: 'ground', piece: 'entry-steps', height: 60 },
        } as Furniture;
        expect(raisedHints([steps])).toEqual([]);
        // Off to one side of it, they don't count
        expect(raisedHints([{ ...steps, x: 700 }])).toHaveLength(1);
    });
});
