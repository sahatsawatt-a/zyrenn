import { describe, expect, it } from 'vitest';
import { facingOf, turnFacing } from './furniture';
import { findMistakes } from './mistakes';
import type { PlanItem } from './model';
import { settingsOf } from './model';

// A wall along y = 0 from x 0 to 1000, 20 thick: its south face at y 10
const wall: PlanItem = {
    id: 'w1',
    kind: 'wall',
    x: 0,
    y: -10,
    width: 1000,
    height: 20,
    rotation: 0,
    text: '',
    plan: {
        storey: 'ground',
        a: { x: 0, y: 0 },
        b: { x: 1000, y: 0 },
        thickness: 20,
    },
};

/** A piece by its middle, facing a way. */
const piece = (
    id: string,
    kind: string,
    mx: number,
    my: number,
    w: number,
    d: number,
    turn: number,
): PlanItem => {
    const r = (turn * Math.PI) / 180;

    return {
        id,
        kind: 'furniture',
        x: mx - ((w / 2) * Math.cos(r) - (d / 2) * Math.sin(r)),
        y: my - ((w / 2) * Math.sin(r) + (d / 2) * Math.cos(r)),
        width: w,
        height: d,
        rotation: turn,
        text: '',
        plan: { storey: 'ground', piece: kind, height: 100 },
    };
};

const mistakes = (...items: PlanItem[]) =>
    findMistakes([wall, ...items], settingsOf(null), 'ground').map((m) => [
        m.id,
        m.text,
    ]);

describe('which way a piece faces', () => {
    it('says it in words and back', () => {
        expect(turnFacing('north')).toBe(180);
        expect(facingOf(270)).toBe('east');
        expect(facingOf(-90)).toBe('east');
    });

    it('wants a sign with its back on the wall, not its face', () => {
        // On the wall's south face, facing south into the room: right
        expect(
            mistakes(
                piece('s1', 'wall-sign', 500, 15, 200, 10, turnFacing('south')),
            ),
        ).toEqual([]);
        // Turned to face the wall
        expect(
            mistakes(
                piece('s2', 'wall-sign', 500, 15, 200, 10, turnFacing('north')),
            )[0][1],
        ).toContain('faces the wall it is on');
        // Hung on nothing
        expect(
            mistakes(piece('s3', 'wall-sign', 500, 300, 200, 10, 0))[0][1],
        ).toContain('hangs on no wall');
    });

    it('wants a charger facing out from the wall it stands at', () => {
        expect(
            mistakes(
                piece('c1', 'ev-charger', 300, 25, 40, 30, turnFacing('north')),
            )[0][1],
        ).toContain('turn it round (to face south)');
        expect(
            mistakes(
                piece('c2', 'ev-charger', 300, 25, 40, 30, turnFacing('south')),
            ),
        ).toEqual([]);
    });

    it('sits staff behind a counter, and at the front of a desk', () => {
        // A counter facing south (its high front to the customers): staff sit north of it
        const counter = piece(
            'k1',
            'reception-desk',
            500,
            400,
            240,
            80,
            turnFacing('south'),
        );
        expect(
            mistakes(
                counter,
                piece(
                    'ch1',
                    'office-chair',
                    500,
                    320,
                    60,
                    60,
                    turnFacing('south'),
                ),
            ),
        ).toEqual([]);
        expect(
            mistakes(
                counter,
                piece(
                    'ch2',
                    'office-chair',
                    500,
                    480,
                    60,
                    60,
                    turnFacing('north'),
                ),
            )[0][1],
        ).toContain('wrong side of the reception desk');
        // A desk facing south: its chair south of it, facing north to it
        const desk = piece(
            'd1',
            'desk',
            500,
            400,
            140,
            70,
            turnFacing('south'),
        );
        expect(
            mistakes(
                desk,
                piece(
                    'ch3',
                    'office-chair',
                    500,
                    470,
                    60,
                    60,
                    turnFacing('north'),
                ),
            ),
        ).toEqual([]);
        expect(
            mistakes(
                desk,
                piece(
                    'ch4',
                    'office-chair',
                    500,
                    470,
                    60,
                    60,
                    turnFacing('south'),
                ),
            )[0][1],
        ).toContain('faces away from the desk');
    });
});
