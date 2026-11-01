import { useEventListener } from '@vueuse/core';
import type { DesignPlan } from './useDesign';

// Ctrl+Z steps back, Ctrl+Shift+Z (or Ctrl+Y) on again -- outside a field
// or the text, which keep their own
export function useUndoKeys(plan: DesignPlan, editable: boolean) {
    useEventListener(window, 'keydown', (event: KeyboardEvent) => {
        const key = event.key.toLowerCase();
        const at = event.target as HTMLElement | null;

        if (
            !editable ||
            !(event.ctrlKey || event.metaKey) ||
            (key !== 'z' && key !== 'y') ||
            at?.closest(
                'input, textarea, select, [contenteditable="true"], .cm-editor',
            )
        ) {
            return;
        }

        event.preventDefault();

        if (key === 'y' || event.shiftKey) {
            plan.redo();
        } else {
            plan.undo();
        }
    });
}
