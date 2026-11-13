import { describe, expect, it } from 'vitest';
import type { EmojiKind } from './emoji';
import { findEmoji } from './emoji';
import list from './emoji.json';

const kinds = list as EmojiKind[];
const first = (query: string, count = 1) =>
    findEmoji(kinds, query)
        .slice(0, count)
        .map((one) => one[0])
        .join('');

describe('the emoji list', () => {
    it('has every kind, far more than a handful each', () => {
        expect(kinds.map((kind) => kind.name)).toEqual([
            'Faces',
            'People',
            'Animals and nature',
            'Food and drink',
            'Travel and places',
            'Activities',
            'Things',
            'Symbols',
            'Flags',
        ]);
        expect(kinds.flatMap((kind) => kind.emoji).length).toBeGreaterThan(
            1500,
        );
    });

    it('keeps the ones a picker test or a callout relies on', () => {
        const all = new Set(
            kinds.flatMap((kind) => kind.emoji.map((e) => e[0])),
        );

        for (const emoji of ['😀', '👍', '💡', '⚠️', '✅', '❗']) {
            expect(all.has(emoji)).toBe(true);
        }
    });
});

describe('finding an emoji', () => {
    it('puts the one named just that first', () => {
        expect(first('fire')).toBe('🔥');
        expect(first('rocket')).toBe('🚀');
        expect(first('thumbs up')).toBe('👍');
    });

    it('finds by a word that is not in its name', () => {
        expect(findEmoji(kinds, 'idea').map((one) => one[0])).toContain('💡');
        expect(findEmoji(kinds, 'warn').map((one) => one[0])).toContain('⚠️');
    });

    it('finds in Thai too', () => {
        expect(first('จรวด')).toBe('🚀');
        expect(first('ไฟ')).toBe('🔥');
        expect(findEmoji(kinds, 'แมว').map((one) => one[0])).toContain('🐱');
    });

    it('needs every word asked for, in any case', () => {
        expect(first('FACE grinning')).toBe('😀');
        expect(findEmoji(kinds, 'rocket banana')).toEqual([]);
    });

    it('finds nothing for nothing, and only so many', () => {
        expect(findEmoji(kinds, '   ')).toEqual([]);
        expect(findEmoji(kinds, 'face', 20)).toHaveLength(20);
    });
});
