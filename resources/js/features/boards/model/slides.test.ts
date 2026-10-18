import { describe, expect, it } from 'vitest';
import type { Item, ItemKind } from './items';
import { makeItem } from './items';
import {
    GAP_ACROSS,
    GAP_DOWN,
    arranged,
    carriedBy,
    offSlide,
    slideCopied,
    slidesOf,
} from './slides';

const at = (
    id: string,
    kind: ItemKind,
    x: number,
    y: number,
    more: Partial<Item> = {},
): Item => ({
    ...makeItem(kind, x, y),
    id,
    ...more,
});

const frame = (id: string, x: number, y: number) =>
    at(id, 'frame', x, y, { width: 960, height: 540 });

const ids = (items: Item[]) => items.map((item) => item.id).sort();

describe('carriedBy', () => {
    it('takes what sits on a frame and the notes that belong to it', () => {
        const items = [
            frame('A', 0, 0),
            at('on', 'rect', 100, 100),
            at('note', 'sticky', 1000, 0, { slide: 'A' }),
            at('else', 'sticky', 1000, 400),
            frame('B', 3000, 0),
            at('onB', 'rect', 3100, 100),
        ];

        expect(ids(carriedBy(items, ['A']))).toEqual(['note', 'on']);
    });

    it('leaves locked things where they are, unless asked', () => {
        const items = [
            frame('A', 0, 0),
            at('pinned', 'rect', 100, 100, { locked: true }),
        ];

        expect(carriedBy(items, ['A'])).toEqual([]);
        expect(ids(carriedBy(items, ['A'], { locked: true }))).toEqual([
            'pinned',
        ]);
    });

    it('takes a frame inside it, and what is on that', () => {
        const items = [
            frame('A', 0, 0),
            at('inner', 'frame', 100, 100, { width: 300, height: 200 }),
            at('deep', 'rect', 150, 150, { width: 40, height: 40 }),
        ];

        expect(ids(carriedBy(items, ['A']))).toEqual(['deep', 'inner']);
    });
});

describe('offSlide', () => {
    it('is the notes sitting off the slide they belong to', () => {
        const items = [
            frame('A', 0, 0),
            at('beside', 'sticky', 1000, 0, { slide: 'A' }),
            at('onIt', 'sticky', 100, 100, { slide: 'A' }),
            at('gone', 'sticky', 1000, 300, { slide: 'nothing' }),
        ];

        expect([...offSlide(items)]).toEqual(['beside']);
    });
});

describe('slidesOf', () => {
    it('is the frames on no other frame, in their order', () => {
        const items = [
            frame('B', 2000, 0),
            at('inner', 'frame', 2100, 100, { width: 300, height: 200 }),
            frame('A', 0, 0),
        ];

        expect(slidesOf(items).map((item) => item.id)).toEqual(['B', 'A']);
    });
});

describe('arranged', () => {
    // Out of place, and presented B, A, C
    const board = () => [
        frame('B', 500, 900),
        at('onB', 'text', 600, 1000),
        at('noteB', 'sticky', 1500, 900, { slide: 'B' }),
        frame('A', -300, 4000),
        frame('C', 7000, -2000),
        at('pinned', 'rect', 7100, -1900, { locked: true }),
    ];

    it('lays them out in the order presented, from where the first one is', () => {
        const items = board();
        const changes = arranged(items, 'row');
        const placed = (id: string) => ({
            ...items.find((item) => item.id === id)!,
            ...changes.get(id),
        });
        // B's room is B and its note: as wide as both
        const note = items.find((item) => item.id === 'noteB')!;
        const room = note.x + note.width - 500;

        expect(changes.has('B')).toBe(false);
        expect(placed('A')).toMatchObject({
            x: 500 + room + GAP_ACROSS,
            y: 900,
        });
        expect(placed('C')).toMatchObject({
            x: 500 + 2 * (room + GAP_ACROSS),
            y: 900,
        });
    });

    it('carries what is on each, locked or not, and its notes beside it', () => {
        const items = board();
        const changes = arranged(items, 2);
        const c = changes.get('C')!;
        const pinned = changes.get('pinned')!;

        // Two to a row: C starts the second row
        expect(c.x).toBe(500);
        expect(c.y).toBe(900 + 540 + GAP_DOWN);
        expect(pinned.x! - c.x!).toBe(100);
        expect(pinned.y! - c.y!).toBe(100);
    });

    it('changes nothing laid out already, and never the order', () => {
        const items = board();
        const once = items.map((item) => ({
            ...item,
            ...arranged(items, 3).get(item.id),
        }));

        expect(arranged(once, 3).size).toBe(0);
        expect(once.map((item) => item.id)).toEqual(
            items.map((item) => item.id),
        );
    });
});

describe('slideCopied', () => {
    it('follows its slide to the copy, or stays with the one it had', () => {
        const copies = new Map([['A', 'A2']]);

        expect(slideCopied({ slide: 'A' }, copies).slide).toBe('A2');
        expect(slideCopied({ slide: 'B' }, copies).slide).toBe('B');
    });
});
