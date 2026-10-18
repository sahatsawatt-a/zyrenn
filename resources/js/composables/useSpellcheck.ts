import { usePage } from '@inertiajs/vue3';
import { computed } from 'vue';

/**
 * Whether the browser checks the spelling of what this person writes: on
 * unless they turned it off (Settings → Appearance). For what holds words to
 * be read -- a note's prose, a label, a ticket. Code, diagram sources and link
 * addresses are never checked, whatever this says.
 */
export function useSpellcheck() {
    const page = usePage();

    return computed(() => page.props.auth?.user?.spellcheck !== false);
}
