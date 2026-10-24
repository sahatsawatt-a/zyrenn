import { describe, expect, it } from 'vitest';
import {
    DECK_THEMES,
    SLIDE_LAYOUTS,
    artOf,
    deckLook,
    decorOf,
    filledIn,
    nextSlideAt,
    slideOf,
    slideKind,
    slidesRestyled,
} from './deck';
import { makeItem } from '../model/items';
import type { Item } from '../model/items';

const frame = (x: number, extra: Partial<Item> = {}): Item => ({
    ...makeItem('frame', x, 0),
    ...extra,
});

const layout = (id: string) => SLIDE_LAYOUTS.find((one) => one.id === id)!;

describe("a deck's look", () => {
    it('is its theme, with what it says over it', () => {
        expect(deckLook(null).id).toBe('paper');
        expect(deckLook({ theme: 'night' }).background).toBe('#0f172a');
        expect(deckLook({ theme: 'night', accent: '#ff0000' })).toMatchObject({
            background: '#0f172a',
            accent: '#ff0000',
        });
        // A theme that is not one is the first
        expect(deckLook({ theme: 'neon' }).id).toBe('paper');
    });
});

describe('what every slide has written on it', () => {
    it('fills in the names, a slide at a time', () => {
        expect(
            filledIn('{title} · {n} of {count} · {nope}', {
                title: 'Q3',
                n: '2',
                count: '5',
            }),
        ).toBe('Q3 · 2 of 5 · {nope}');
    });

    it('is nothing when the deck writes nothing', () => {
        expect(decorOf([frame(0)], { theme: 'night' }, 'Q3').size).toBe(0);
    });

    it('counts every slide, carries a section on, and leaves a bare one be', () => {
        const items = [
            frame(0, { id: 'cover', bare: true, text: 'Cover' }),
            frame(1000, { id: 'a', section: 'Results', text: 'Up' }),
            frame(2000, { id: 'b', text: 'Down' }),
            frame(3000, { id: 'gone', hidden: true }),
        ];
        const decor = decorOf(
            items,
            { header: '{section}', footer: '{title}: {slide}', numbers: true },
            'Q3',
        );

        expect(decor.has('cover')).toBe(false);
        expect(decor.get('a')).toMatchObject({
            header: 'Results',
            footer: 'Q3: Up',
            number: '2',
        });
        expect(decor.get('b')).toMatchObject({
            header: 'Results',
            number: '3',
        });
        expect(decor.has('gone')).toBe(false);
    });

    it("grows with the slide, in the deck's quiet colour", () => {
        const [decor] = decorOf(
            [frame(0, { id: 'big', width: 1920, height: 1080 })],
            { theme: 'ivory', numbers: true },
            '',
        ).values();

        expect(decor).toMatchObject({
            scale: 2,
            margin: 112,
            color: '#78716c',
        });
    });
});

describe('a new slide', () => {
    it('goes to the right of the last, level with it', () => {
        expect(nextSlideAt([])).toEqual({ x: 0, y: 0 });
        expect(
            nextSlideAt([
                frame(0),
                { ...frame(1200), y: 300 },
                makeItem('rect', 5000, 0),
            ]),
        ).toEqual({ x: 1200 + 960 + 80, y: 300 });
    });

    it("is laid out in the deck's look, with words to type over", () => {
        const [slide, kicker, title, subtitle] = slideOf(
            layout('title'),
            { x: 100, y: 50 },
            { theme: 'ivory' },
            { title: 'Q3 in review' },
        );

        expect(slide).toMatchObject({
            kind: 'frame',
            x: 100,
            y: 50,
            width: 960,
            height: 540,
            fill: '#faf7f0',
            text: 'Q3 in review',
            bare: true,
        });
        expect(kicker).toMatchObject({
            kind: 'text',
            x: 156,
            caps: true,
            color: '#b45309',
            text: 'Kicker',
        });
        expect(title).toMatchObject({
            x: 156,
            y: 256,
            fontSize: 44,
            fontFamily: 'serif',
            color: '#1c1917',
            text: 'Q3 in review',
        });
        expect(subtitle).toMatchObject({ fontFamily: 'sans', rich: true });
    });

    it('begins a section with its title, and keeps room for a picture', () => {
        const [section] = slideOf(layout('section'), { x: 0, y: 0 }, null, {
            title: 'Results',
        });
        expect(section.section).toBe('Results');

        const picture = slideOf(
            layout('picture-right'),
            { x: 0, y: 0 },
            null,
        ).find((item) => item.kind === 'rect');
        expect(picture).toMatchObject({
            lineStyle: 'dashed',
            fill: 'transparent',
        });
    });
});

describe('every slide put in the look', () => {
    it('recolours frames and the words on them, and nothing else', () => {
        const items = [
            frame(0, { id: 'f', fill: '#ffffff', gradient: '#000000' }),
            { ...makeItem('text', 100, 100), id: 'title', fontSize: 40 },
            {
                ...makeItem('text', 100, 200),
                id: 'kick',
                fontSize: 14,
                caps: true,
            },
            { ...makeItem('text', 100, 300), id: 'body', fontSize: 20 },
            { ...makeItem('rect', 100, 300), id: 'shape', fill: '#fde68a' },
            { ...makeItem('text', 5000, 5000), id: 'off', fontSize: 20 },
        ];

        const changes = slidesRestyled(items, { theme: 'forest' });

        expect(changes.get('f')).toMatchObject({
            fill: '#052e2b',
            gradient: '',
        });
        expect(changes.get('title')).toMatchObject({
            fontFamily: 'serif',
            color: '#ecfdf5',
        });
        expect(changes.get('kick')).toMatchObject({ color: '#fbbf24' });
        expect(changes.get('body')).toMatchObject({ fontFamily: 'sans' });
        expect(changes.has('shape')).toBe(false);
        expect(changes.has('off')).toBe(false);
    });
});

const end = (x: number, y: number) => ({ item: null, side: null, x, y });

describe('a designed theme', () => {
    it('tells a title slide, a divider and any other apart', () => {
        const words = (x: number, id: string): Item => ({
            ...makeItem('text', x + 100, 200),
            id,
        });
        const title = frame(0, { bare: true });
        const divider = frame(1000, { section: 'Part two' });
        const full = frame(2000, { section: 'Part three' });
        const items = [
            title,
            divider,
            words(1000, 'kicker'),
            words(1000, 'name'),
            full,
            { ...makeItem('rect', 2100, 200), id: 'box' },
        ];

        expect(slideKind(title, items)).toBe('title');
        expect(slideKind(divider, items)).toBe('section');
        // A section's first slide with more than words on it is any other
        expect(slideKind(full, items)).toBe('content');
        expect(slideKind(frame(3000), items)).toBe('content');
    });

    it("draws each kind's art in the theme's colours, and none for a plain theme", () => {
        const title = artOf({ theme: 'circuit' }, 'title')!;

        expect(title.background).toEqual({
            from: '#0b3b38',
            to: '#0f766e',
            angle: 135,
        });
        // A tone by its name is the theme's colour
        expect(artOf({ theme: 'circuit' }, 'content')!.pieces[0]).toMatchObject(
            { rect: [0, 0, 10, 540], fill: '#0d9488' },
        );
        expect(artOf({ theme: 'circuit' }, 'content')!.pieces[1].fill).toBe(
            '#f59e0b',
        );
        // A background the deck says itself is that colour, without a blend
        expect(
            artOf({ theme: 'circuit', background: '#000000' }, 'title')!
                .background,
        ).toBeNull();
        expect(artOf({ theme: 'night' }, 'title')).toBeNull();
    });

    it('has a master for every kind, and says what it is like', () => {
        for (const theme of DECK_THEMES.filter((one) => one.masters)) {
            expect(theme.about, theme.id).toBeTruthy();
            expect(Object.keys(theme.masters!).sort(), theme.id).toEqual([
                'content',
                'section',
                'title',
            ]);
        }
    });

    it("puts each kind of slide in its own master's colours", () => {
        const items = [
            frame(0, { id: 'cover', bare: true }),
            { ...makeItem('text', 100, 200), id: 'big', fontSize: 44 },
            frame(1000, { id: 'point' }),
            { ...makeItem('text', 1100, 200), id: 'line', fontSize: 20 },
        ];

        const changes = slidesRestyled(items, { theme: 'circuit' });

        // A blend's first colour, under the art drawn over it
        expect(changes.get('cover')).toMatchObject({ fill: '#0b3b38' });
        expect(changes.get('big')).toMatchObject({
            fontFamily: 'display',
            color: '#ffffff',
        });
        expect(changes.get('point')).toMatchObject({ fill: '#ffffff' });
        expect(changes.get('line')).toMatchObject({
            fontFamily: 'modern',
            color: '#0f172a',
        });
    });

    it('darkens a line the new background would swallow, by where its ends are', () => {
        const items = [
            frame(0, { id: 'cover', bare: true }),
            frame(1000, { id: 'point' }),
            // At 0,0 as every arrow is, but drawn on the second slide
            {
                ...makeItem('arrow', 0, 0),
                id: 'pale',
                stroke: '#f8fafc',
                from: end(1100, 200),
                to: end(1400, 200),
            },
            {
                ...makeItem('arrow', 0, 0),
                id: 'teal',
                stroke: '#0d9488',
                from: end(1100, 300),
                to: end(1400, 300),
            },
        ];

        const changes = slidesRestyled(items, { theme: 'circuit' });

        expect(changes.get('pale')).toMatchObject({ stroke: '#0f172a' });
        // One that shows well on white keeps its colour
        expect(changes.has('teal')).toBe(false);
    });
});
