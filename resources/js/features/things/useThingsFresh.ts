import { router } from '@inertiajs/vue3';
import { onBeforeUnmount, onMounted } from 'vue';
import { useSpaceChanges } from '@/composables/useSpaceChanges';

// Whether things are on, for the list and a thing's page alike: at once as one
// comes on or goes off (ListChanged), and asked again behind the person's
// back -- its news, a moment after opening, every 15 s -- only when nothing is
// open: a menu, a list to pick from or a dialog would be closed by the redraw.
// The next one catches up. `only` is the page prop reloaded.
export function useThingsFresh(only: string) {
    function freshen() {
        if (
            document.visibilityState === 'visible' &&
            !document.querySelector(
                '[role="listbox"], [role="menu"], [role="dialog"]',
            )
        ) {
            router.reload({ only: [only] });
        }
    }

    useSpaceChanges(['things'], freshen);

    let fresh: ReturnType<typeof setInterval> | null = null;

    // A thing that came on or went off while this page was opening -- its news
    // broadcast before the page was listening -- is caught a moment after
    let opening: ReturnType<typeof setTimeout> | null = null;

    onMounted(() => {
        opening = setTimeout(freshen, 2000);
        fresh = setInterval(freshen, 15_000);
    });
    onBeforeUnmount(() => opening && clearTimeout(opening));
    onBeforeUnmount(() => fresh && clearInterval(fresh));
}
