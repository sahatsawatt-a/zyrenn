import { describe, expect, it } from 'vitest';
import fixture from '../../../../../tests/fixtures/strums.json';
import { guitarShape, patternNotes, patternOf } from './strums';
import type { PatternKind, PatternOptions } from './strums';

describe('chords on a guitar and a bass', () => {
    it.each(fixture.shapes)(
        '$name with a capo at $capo is shaped as a guitar plays it',
        ({ name, capo, strings }) => {
            expect(guitarShape(name, capo)).toEqual(strings);
        },
    );

    it.each(fixture.cases)(
        '$kind "$said" plays as App\\Support\\Music\\Strums does',
        (one) => {
            expect(
                patternNotes(
                    one.chords,
                    patternOf(
                        one.kind as PatternKind,
                        one.said,
                        one.options as PatternOptions,
                    ),
                    one.beats,
                    one.to_bar,
                    one.tempo,
                ),
            ).toEqual(one.notes);
        },
    );

    it('plays harder louder, and quicker across the strings', () => {
        const at = (intensity: number) =>
            patternNotes(
                [{ bar: 1, name: 'C' }],
                patternOf('strum', 'D-------', { intensity }),
                4,
                1,
                60,
            );
        const soft = at(0.1);
        const hard = at(1);

        expect(hard[0].v).toBeGreaterThan(soft[0].v);
        expect(hard[1].t - hard[0].t).toBeLessThan(soft[1].t - soft[0].t);
    });
});
