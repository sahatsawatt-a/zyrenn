import { describe, expect, it } from 'vitest';
import {
    errorSample,
    outputsOf,
    shownStatus,
    statusLook,
    summaryOf,
} from './steps';
import type { NodeType, StepNode } from './types';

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

describe('a step set to take its error path', () => {
    const step = (onError: StepNode['onError'], type = 'output.log') =>
        ({ type, onError, config: {} }) as unknown as StepNode;
    const kind = (trigger = false) =>
        ({ trigger, outputs: ['out'] }) as unknown as NodeType;

    it('has that way out last, only when set to', () => {
        expect(outputsOf(step('branch'), kind())).toEqual(['out', 'on-error']);
        expect(outputsOf(step('stop'), kind())).toEqual(['out']);
        expect(outputsOf(step('continue'), kind())).toEqual(['out']);
    });

    it('comes after a Switch its own ways, otherwise last among them', () => {
        const parted = {
            ...step('branch', 'logic.switch'),
            config: { ways: [{ name: 'big' }] },
        };

        expect(outputsOf(parted, kind())).toEqual([
            'big',
            'otherwise',
            'on-error',
        ]);
    });

    it('never on what starts a run', () => {
        expect(outputsOf(step('branch'), kind(true))).toEqual(['out']);
    });

    it('reads as neither failed nor succeeded once it went that way', () => {
        expect(shownStatus({ status: 'succeeded', handle: 'on-error' })).toBe(
            'errored',
        );
        expect(shownStatus({ status: 'succeeded', handle: 'out' })).toBe(
            'succeeded',
        );
        expect(shownStatus({ status: 'failed', handle: null })).toBe('failed');
        expect(statusLook('errored').label).toBe('Failed, took its error path');
    });

    it('offers what the steps after it will read', () => {
        expect(errorSample({ label: 'Pay', key: 'pay' })).toEqual({
            error: 'What went wrong',
            message: 'What went wrong',
            step: 'Pay',
            key: 'pay',
            attempt: 1,
        });
    });
});
