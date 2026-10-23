import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useTextHistory } from './useTextHistory';

describe('useTextHistory', () => {
    it('steps back and on, changes close together as one step', () => {
        vi.useFakeTimers();
        const text = ref('a');
        const history = useTextHistory(text);

        text.value = 'ab';
        text.value = 'abc';
        vi.advanceTimersByTime(2000);
        text.value = 'abcd';

        history.undo();
        expect(text.value).toBe('abc');
        history.undo();
        expect(text.value).toBe('a');
        expect(history.canUndo.value).toBe(false);

        history.redo();
        expect(text.value).toBe('abc');

        // A new change after stepping back drops what was ahead
        text.value = 'x';
        expect(history.canRedo.value).toBe(false);
        history.undo();
        expect(text.value).toBe('abc');
        vi.useRealTimers();
    });

    it('forgets what came before another copy', () => {
        const text = ref('mine');
        const history = useTextHistory(text);

        text.value = 'theirs';
        history.forget();

        expect(history.canUndo.value).toBe(false);
    });
});
