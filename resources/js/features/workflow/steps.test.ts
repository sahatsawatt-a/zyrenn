import { describe, expect, it } from 'vitest';
import { summaryOf } from './steps';
import type { NodeType } from './types';

const said = (description: string) => summaryOf({ description } as NodeType);

describe('summaryOf', () => {
    it('keeps the first sentence alone', () => {
        expect(
            said(
                'Starts a run when you press Run. What it gives out is the test data below.',
            ),
        ).toBe('Starts a run when you press Run.');
    });

    it('leaves what a step gives out to its settings', () => {
        expect(
            said(
                'Reads a news feed -- RSS, Atom or JSON Feed -- at a public address. Gives out title and link.',
            ),
        ).toBe('Reads a news feed.');
        expect(
            said(
                'Runs one of your suites of browser checks now, in a real browser, and gives out passed (true or false).',
            ),
        ).toBe(
            'Runs one of your suites of browser checks now, in a real browser.',
        );
        expect(said('Asks LINE for the rich menus: gives out menus.')).toBe(
            'Asks LINE for the rich menus.',
        );
    });

    it('does not cut a sentence down to a word or two', () => {
        expect(said('Reads one: the run.')).toBe('Reads one: the run.');
    });

    it('is empty with no description', () => {
        expect(summaryOf(undefined)).toBe('');
    });
});
