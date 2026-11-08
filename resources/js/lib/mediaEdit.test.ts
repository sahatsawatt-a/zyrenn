import { describe, expect, it } from 'vitest';
import { inPiece, splitAt } from '@/components/media-editor/pieces';
import {
    held,
    setExport,
    setGrade,
    setGradeChannel,
    setSound,
    total,
    transitionMost,
} from './mediaEdit';
import type { MediaEdit, Piece } from './mediaEdit';

const piece = (from: number, to: number, more: Partial<Piece> = {}): Piece => ({
    source: 'a',
    from,
    to,
    speed: 1,
    mute: false,
    ...more,
});
const fade = (duration: number) => ({
    transition: { kind: 'fade' as const, duration },
});
const edit = (): MediaEdit => ({
    pieces: [piece(0, 5)],
    frame: { aspect: 'original', x: 0.5, y: 0.5, size: 0 },
    texts: [],
    sound: { own: 1, music: null, music_volume: 0.5 },
    fade: { in: 0, out: 0 },
});

describe('transitions', () => {
    const pieces = [
        piece(0, 4, fade(1)),
        piece(0, 2, { speed: 2 }),
        piece(0, 3),
    ];

    it('shorten the edit by what they overlap', () => {
        expect(total(pieces)).toBe(4 + 1 + 3 - 1);
        expect(held(pieces, 0)).toBe(3);
    });

    it('count for nothing on the last piece', () => {
        expect(total([piece(0, 2), piece(0, 3, fade(1))])).toBe(5);
    });

    it('move what the playhead is in', () => {
        expect(inPiece(pieces, 2.9).at).toBe(0);
        expect(inPiece(pieces, 3.1).at).toBe(1);
        expect(inPiece(pieces, 4.5).at).toBe(2);
    });

    it('may be as long as both pieces allow', () => {
        expect(transitionMost(pieces, 0)).toBe(1);
        expect(transitionMost(pieces, 2)).toBe(0);
        // The second piece already gives a second to the first's transition
        expect(
            transitionMost([piece(0, 4, fade(1)), piece(0, 3), piece(0, 8)], 1),
        ).toBe(2);
    });

    it('stay with the second half of a piece cut in two', () => {
        const cut = [piece(0, 4, fade(1)), piece(0, 4)];

        expect(splitAt(cut, 1)).toBe(1);
        expect(cut[0].transition).toBeUndefined();
        expect(cut[1].transition?.duration).toBe(1);
        expect(total(cut)).toBe(7);
    });
});

describe('what changes nothing', () => {
    it('is not kept on a piece', () => {
        const one = piece(0, 1);

        setGrade(one, 'exposure', 1);
        expect(one.grade).toEqual({ exposure: 1 });
        setGrade(one, 'exposure', 0);
        expect('grade' in one).toBe(false);

        setGradeChannel(one, 'lift', 1, 0.1);
        expect(one.grade).toEqual({ lift: [0, 0.1, 0] });
        setGradeChannel(one, 'lift', 1, 0);
        expect('grade' in one).toBe(false);
    });

    it('is not kept on the edit', () => {
        const whole = edit();
        const before = JSON.stringify(whole);

        setExport(whole, 'crf', 20);
        expect(whole.export).toEqual({ crf: 20 });
        setExport(whole, 'crf', null);
        setSound(whole, 'duck', 6);
        setSound(whole, 'duck', 0);
        expect(JSON.stringify(whole)).toBe(before);
    });
});

describe('title cards and films fitted whole', () => {
    it('makes a card of its words, at most LONGEST_CARD long, and it makes a video', async () => {
        const { LONGEST_CARD, makesVideo, titleCard } =
            await import('./mediaEdit');
        const card = titleCard('Shop demo', 60);

        expect(card).toMatchObject({
            source: '',
            card: { text: 'Shop demo' },
            from: 0,
            to: LONGEST_CARD,
            mute: true,
        });
        expect(makesVideo({ pieces: [card] } as never, {})).toBe(true);
    });

    it('says the background, black unless a #rrggbb is set', async () => {
        const { backgroundOf } = await import('./mediaEdit');

        expect(
            backgroundOf({ frame: { background: '#1e293b' } } as never),
        ).toBe('#1e293b');
        expect(backgroundOf({ frame: { background: 'red' } } as never)).toBe(
            '#000000',
        );
        expect(backgroundOf({ frame: {} } as never)).toBe('#000000');
    });

    it('does not cut a card in two', async () => {
        const { titleCard } = await import('./mediaEdit');
        const { splitAt } = await import('@/components/media-editor/pieces');
        const pieces = [titleCard('A', 4)];

        expect(splitAt(pieces, 2)).toBeNull();
        expect(pieces).toHaveLength(1);
    });
});
