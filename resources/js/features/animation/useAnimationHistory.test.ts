import { describe, expect, it } from 'vitest';
import { effectScope, ref } from 'vue';
import { keyed } from './timeline';
import type { Tracks } from './timeline';
import {
    MOST_STEPS,
    history,
    typingIn,
    undoKey,
    useAnimationHistory,
} from './useAnimationHistory';

const start: Tracks = { armR: [{ at: 0, value: 4 }] };
// The tracks after n changes, each a new object as keyed() makes them
const after = (n: number): Tracks[] => {
    const all: Tracks[] = [];
    let tracks = start;

    for (let i = 1; i <= n; i++) {
        tracks = keyed(tracks, 'armR', i / 24, i);
        all.push(tracks);
    }

    return all;
};

describe('history', () => {
    it('steps back and on again through what was recorded', () => {
        const [one, two] = after(2);
        const steps = history(start);

        expect(steps.canUndo()).toBe(false);
        steps.record(one);
        steps.record(two);
        expect(steps.undo()).toBe(one);
        expect(steps.undo()).toBe(start);
        expect(steps.canRedo()).toBe(true);
        expect(steps.redo()).toBe(one);
        expect(steps.redo()).toBe(two);
        expect(steps.redo()).toBeUndefined();
        expect(steps.current()).toBe(two);
    });

    it('keeps the tracks themselves, not copies', () => {
        const [one] = after(1);
        const steps = history(start);

        steps.record(one);
        expect(steps.undo()).toBe(start);
    });

    it('drops what was undone once something new is recorded', () => {
        const [one, two, three] = after(3);
        const steps = history(start);

        steps.record(one);
        steps.record(two);
        steps.undo();
        steps.record(three);
        expect(steps.canRedo()).toBe(false);
        expect(steps.redo()).toBeUndefined();
        expect(steps.undo()).toBe(one);
        expect(steps.undo()).toBe(start);
    });

    it('does nothing undoing past the start', () => {
        const [one] = after(1);
        const steps = history(start);

        expect(steps.undo()).toBeUndefined();
        steps.record(one);
        steps.undo();
        expect(steps.undo()).toBeUndefined();
        expect(steps.current()).toBe(start);
        expect(steps.redo()).toBe(one);
    });

    it('keeps 100 steps at most', () => {
        const all = after(150);
        const steps = history(start);

        all.forEach((tracks) => steps.record(tracks));

        let undone = 0;

        while (steps.undo()) {
            undone++;
        }

        expect(MOST_STEPS).toBe(100);
        expect(undone).toBe(100);
        // The oldest kept: 150 changes less the 100 that can be undone
        expect(steps.current()).toBe(all[49]);
    });

    it('makes one step of a drag recorded under one key', () => {
        const [one, two, three, four] = after(4);
        const steps = history(start);

        steps.record(one);
        steps.record(two, { merge: 'drag-armR-1' });
        steps.record(three, { merge: 'drag-armR-1' });
        steps.record(four, { merge: 'drag-armR-1' });
        expect(steps.undo()).toBe(one);
        expect(steps.redo()).toBe(four);
    });

    it('starts a new step for a new gesture, or after an undo', () => {
        const [one, two, three, four] = after(4);
        const steps = history(start);

        steps.record(one, { merge: 'drag-armR-1' });
        steps.record(two, { merge: 'drag-armR-2' });
        expect(steps.undo()).toBe(one);
        steps.record(three, { merge: 'drag-armR-2' });
        steps.record(four, { merge: 'drag-armR-2' });
        expect(steps.undo()).toBe(one);
        expect(steps.undo()).toBe(start);
    });

    it('takes no step for tracks that did not change', () => {
        const [one] = after(1);
        const steps = history(start);

        steps.record(one);
        steps.record(one);
        steps.undo();
        expect(steps.canUndo()).toBe(false);
    });

    it('starts afresh when cleared', () => {
        const [one, two] = after(2);
        const steps = history(start);

        steps.record(one);
        steps.clear();
        expect(steps.canUndo()).toBe(false);
        expect(steps.current()).toBe(one);
        steps.clear(two);
        expect(steps.current()).toBe(two);
    });
});

describe('useAnimationHistory', () => {
    it('puts the step into the ref and follows it in canUndo and canRedo', () => {
        const scope = effectScope();

        scope.run(() => {
            const tracks = ref<Tracks>(start);
            const steps = useAnimationHistory(tracks);
            const [one] = after(1);

            expect(steps.canUndo.value).toBe(false);
            tracks.value = one;
            steps.record(tracks.value);
            expect(steps.canUndo.value).toBe(true);
            expect(steps.undo()).toBe(true);
            expect(tracks.value.armR).toEqual(start.armR);
            expect(steps.canRedo.value).toBe(true);
            expect(steps.redo()).toBe(true);
            expect(tracks.value.armR).toEqual(one.armR);
            expect(steps.redo()).toBe(false);
        });
        scope.stop();
    });
});

const key = (
    letter: string,
    more: Partial<KeyboardEvent> = {},
): Parameters<typeof undoKey>[0] => ({
    key: letter,
    code: `Key${letter.toUpperCase()}`,
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: null,
    ...more,
});
const element = (tagName: string, more: object = {}) =>
    ({
        tagName: tagName.toUpperCase(),
        isContentEditable: false,
        closest: () => null,
        ...more,
    }) as unknown as EventTarget;

describe('undo keys', () => {
    it('reads Ctrl+Z, Cmd+Z, Ctrl+Shift+Z and Ctrl+Y', () => {
        expect(undoKey(key('z'))).toBe('undo');
        expect(undoKey(key('z', { ctrlKey: false, metaKey: true }))).toBe(
            'undo',
        );
        expect(undoKey(key('Z', { shiftKey: true }))).toBe('redo');
        expect(
            undoKey(
                key('Z', { ctrlKey: false, metaKey: true, shiftKey: true }),
            ),
        ).toBe('redo');
        expect(undoKey(key('y'))).toBe('redo');
        // On a Thai keyboard Z's key gives another letter
        expect(undoKey(key('ผ', { code: 'KeyZ' }))).toBe('undo');
    });

    it('leaves other keys alone', () => {
        expect(undoKey(key('z', { ctrlKey: false }))).toBeNull();
        expect(undoKey(key('z', { altKey: true }))).toBeNull();
        expect(undoKey(key('x', { code: 'KeyX' }))).toBeNull();
    });

    it('leaves a field, a text box or an editable text its own undo', () => {
        for (const target of [
            element('input', { type: 'text' }),
            element('input', { type: 'number' }),
            element('textarea'),
            element('select'),
            element('div', { isContentEditable: true }),
            element('div', { closest: () => ({}) }),
        ]) {
            expect(typingIn(target)).toBe(true);
            expect(undoKey(key('z', { target }))).toBeNull();
        }
    });

    it('undoes from a slider, a button or the page', () => {
        for (const target of [
            element('input', { type: 'range' }),
            element('input', { type: 'checkbox' }),
            element('button'),
            element('canvas'),
            null,
        ]) {
            expect(typingIn(target)).toBe(false);
            expect(undoKey(key('z', { target }))).toBe('undo');
        }
    });
});
