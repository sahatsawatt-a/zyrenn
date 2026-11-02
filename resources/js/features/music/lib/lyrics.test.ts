import { describe, expect, it } from 'vitest';
import {
    applyFit,
    choruses,
    groupsOf,
    ordered,
    partPlace,
    partsOf,
    placeOf,
    planFit,
    readLyrics,
    readPlace,
    spansOf,
    spread,
    writeLyrics,
} from './lyrics';

describe('words to sing as text', () => {
    it('reads parts by heading, and a blank line as a new part', () => {
        const lines = readLyrics(
            'First\n\n[Chorus]\nSecond\nThird\n\nFourth',
            [],
        );

        expect(lines.map((line) => [line.text, line.part])).toEqual([
            ['First', undefined],
            ['Second', 'Chorus'],
            ['Third', 'Chorus'],
            ['Fourth', 'Part 3'],
        ]);
    });

    it('comes back from text as it went', () => {
        const text = 'First\n\n[Chorus]\nSecond\nThird\n\n[Part 3]\nFourth';

        expect(writeLyrics(readLyrics(text, []))).toBe(text);
    });

    it('keeps the places of lines kept, a chorus sung twice each its own', () => {
        const lines = readLyrics('[Chorus]\nSame\n[Again]\nSame\nNew', [
            { text: 'Same', t: 8, part: 'Chorus' },
            { text: 'Same', t: 40, part: 'Again' },
        ]);

        expect(lines.map((line) => line.t)).toEqual([8, 40, null]);
    });
});

describe('a line reworded', () => {
    const before = [
        { text: 'One', t: 0 },
        { text: 'Two', t: 4 },
        { text: 'Three', t: 8 },
    ];

    it('keeps the place of the line it replaced', () => {
        expect(
            readLyrics('One\nTwo, fixed\nThree', before).map((line) => line.t),
        ).toEqual([0, 4, 8]);
    });

    it('but a line added between waits to be placed', () => {
        expect(
            readLyrics('One\nTwo\nNew\nThree', before).map((line) => line.t),
        ).toEqual([0, 4, null, 8]);
    });

    it('nor takes a place from another part', () => {
        expect(
            readLyrics('[Chorus]\nOne, fixed', [
                { text: 'One', t: 0, part: 'Verse' },
            ]).map((line) => line.t),
        ).toEqual([null]);
    });
});

describe('placing the words', () => {
    it('orders them, one waiting staying after the line before it', () => {
        expect(
            ordered([
                { text: 'b', t: 8 },
                { text: 'waiting', t: null },
                { text: 'a', t: 0 },
            ]).map((line) => line.text),
        ).toEqual(['a', 'b', 'waiting']);
        expect(
            ordered([
                { text: 'first', t: null },
                { text: 'a', t: 0 },
            ]).map((line) => line.text),
        ).toEqual(['first', 'a']);
    });

    it('says a place as bar and beat, and reads it back', () => {
        expect(placeOf(47.75, 4)).toBe('12.4.75');
        expect(placeOf(4, 4)).toBe('2.1');
        expect(readPlace('12.4.75', 4)).toBe(47.75);
        expect(readPlace('2', 4)).toBe(4);
        expect(readPlace('2.5', 4)).toBeNull();
        expect(readPlace('0.1', 4)).toBeNull();
        expect(readPlace('soon', 4)).toBeNull();
    });

    it('spreads a part evenly, leaving the others', () => {
        const lines = [
            { text: 'a', t: 2, part: 'Verse' },
            { text: 'b', t: null, part: 'Chorus' },
            { text: 'c', t: null, part: 'Chorus' },
        ];

        expect(spread(lines, 'Chorus', 5, 2, 4).map((line) => line.t)).toEqual([
            2, 16, 24,
        ]);
        expect(spread(lines, null, 1, 1, 4).map((line) => line.t)).toEqual([
            0, 4, 8,
        ]);
        expect(partsOf(lines)).toEqual(['Verse', 'Chorus']);
    });
});

describe('words fitted to the song', () => {
    const SECTIONS = [
        { bar: 1, name: 'Intro' },
        { bar: 5, name: 'Verse 1' },
        { bar: 13, name: 'Pre-chorus' },
        { bar: 17, name: 'Chorus' },
        { bar: 25, name: 'Break' },
        { bar: 29, name: 'Verse 2' },
        { bar: 37, name: 'Chorus' },
        { bar: 45, name: 'Ending' },
    ];
    const spans = spansOf(SECTIONS, 48);
    const fit = (text: string) => {
        const lines = readLyrics(text, []);
        const groups = groupsOf(lines);
        const plan = planFit(groups, spans);

        return {
            lines,
            groups,
            plan,
            placed: applyFit(lines, groups, plan, spans, 4),
        };
    };
    const names = (plan: number[]) => plan.map((at) => spans[at]?.name);

    it('sends what is sung again to the choruses, the rest to the verses', () => {
        const { plan } = fit(
            'a\nb\n\nc\nd\n\nsame\nagain\n\ne\nf\n\nsame\nagain',
        );

        expect(names(plan)).toEqual([
            'Verse 1',
            'Pre-chorus',
            'Chorus',
            'Verse 2',
            'Chorus',
        ]);
    });

    it('puts the one part that comes back on the chorus, not the pre-chorus', () => {
        const { plan } = fit('a\nb\n\nsame\nagain\n\nc\nd\n\nsame\nagain');

        expect(names(plan)).toEqual(['Verse 1', 'Chorus', 'Verse 2', 'Chorus']);
    });

    it('takes two that come back in a row as a pre-chorus and a chorus', () => {
        const { groups, plan } = fit(
            'a\nb\n\nlead\nin\n\nsame\nagain\n\nc\nd\n\nlead\nin\n\nsame\nagain',
        );

        expect(groups.map((group) => group.role)).toEqual([
            'verse',
            'pre',
            'chorus',
            'verse',
            'pre',
            'chorus',
        ]);
        expect(names(plan).slice(0, 3)).toEqual([
            'Verse 1',
            'Pre-chorus',
            'Chorus',
        ]);
    });

    it('knows a chorus split by a blank line, echoes and all, as one', () => {
        const spansHere = spansOf(
            [
                { bar: 1, name: 'Verse 1' },
                { bar: 9, name: 'Chorus' },
                { bar: 17, name: 'Bridge' },
                { bar: 21, name: 'Last chorus' },
            ],
            28,
        );
        const lines = readLyrics(
            'a\nb\n\none\ntwo\nthree\nfour\n\none\n(echo)\ntwo\n\nthree\n(echo)\nfour',
            [],
        );
        const groups = groupsOf(lines);
        const plan = planFit(groups, spansHere);

        expect(plan.map((at) => spansHere[at].name)).toEqual([
            'Verse 1',
            'Chorus',
            'Last chorus',
            'Last chorus',
        ]);
    });

    it('gives an echo no slot of its own, just after the line before it', () => {
        const here = spansOf([{ bar: 1, name: 'Verse' }], 2);
        const lines = readLyrics('one\n(echo)\ntwo', []);
        const groups = groupsOf(lines);

        expect(
            applyFit(lines, groups, [0], here, 4).map((line) => line.t),
        ).toEqual([0, 2, 4]);
    });

    it('tells a chorus left without words from a pre-chorus', () => {
        expect(
            choruses([
                'Intro',
                'Pre-chorus',
                'Chorus',
                'Chorus',
                'Last chorus',
            ]),
        ).toEqual(['Chorus', 'Last chorus']);
    });

    it('says the part’s own bars, not its section’s', () => {
        const { lines, groups } = fit('a\nb\n\nc\nd');
        const plan = [1, 1];

        expect(partPlace(lines, groups, plan, spans, 4, 0)).toMatchObject({
            fromBar: 5,
            toBar: 8,
        });
        expect(partPlace(lines, groups, plan, spans, 4, 1)).toMatchObject({
            fromBar: 9,
            toBar: 12,
        });
    });

    it('never places words in a section nobody sings in', () => {
        const { placed } = fit('a\nb\nc');

        expect(placed.every((line) => (line.t ?? 0) >= 16)).toBe(true);
    });

    it('takes a heading at its word over its place in the order', () => {
        const { plan } = fit('[Chorus]\na\nb\n\n[Verse 2]\nc');

        expect(names(plan)).toEqual(['Chorus', 'Verse 2']);
    });

    it('gives more parts than sections a section to share', () => {
        const { plan, placed } = fit(
            Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n\n'),
        );

        expect(plan).toHaveLength(12);
        expect(placed.every((line) => line.t !== null)).toBe(true);
    });

    it('spreads a section’s lines evenly on the beat, in order', () => {
        const { placed } = fit('[Verse 1]\na\nb\nc\nd');

        expect(placed.map((line) => line.t)).toEqual([16, 24, 32, 40]);
    });

    it('names a part with no name after its section, and keeps one with a name', () => {
        expect(fit('a\nb').placed[0].part).toBe('Verse 1');
        expect(fit('[Hook]\na').placed[0].part).toBe('Hook');
    });

    it('with no sections, spreads over the whole song', () => {
        const whole = spansOf([], 8);
        const lines = readLyrics('a\nb', []);
        const groups = groupsOf(lines);

        expect(
            applyFit(lines, groups, planFit(groups, whole), whole, 4).map(
                (line) => line.t,
            ),
        ).toEqual([0, 16]);
    });

    it('leaves a part without a place when told', () => {
        const lines = readLyrics('a\n\nb', []);
        const groups = groupsOf(lines);

        expect(
            applyFit(lines, groups, [1, -1], spans, 4).map((line) => line.t),
        ).toEqual([16, null]);
    });
});
