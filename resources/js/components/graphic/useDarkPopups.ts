import { onScopeDispose, watch } from 'vue';

const POPUP = '[data-reka-popper-content-wrapper]';

/**
 * Menus, tips and pickers opened from an editor that is dark whatever the
 * app's theme is: they are drawn at the end of the page, outside it, so each
 * is made dark as it is put there, while the editor is `on`.
 */
export function useDarkPopups(on: () => boolean) {
    const darken = (node: Node) => {
        if (node instanceof Element && node.matches(POPUP)) {
            node.classList.add('dark');
        }
    };
    const watcher =
        typeof MutationObserver === 'undefined'
            ? null
            : new MutationObserver((changes) =>
                  changes.forEach((change) =>
                      change.addedNodes.forEach(darken),
                  ),
              );

    watch(
        on,
        (now) =>
            now
                ? watcher?.observe(document.body, { childList: true })
                : watcher?.disconnect(),
        { immediate: true },
    );
    onScopeDispose(() => watcher?.disconnect());
}
