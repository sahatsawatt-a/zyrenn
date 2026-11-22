// The list pages of floor plans and of houses (#140): the same plans, one
// page opening each on its plan, the other on its 3D. What both share: a
// plan as listed, the list following its space, and New asked straight away
// when the page was opened from New elsewhere.
import { onMounted, ref } from 'vue';
import { useSpaceChanges } from '@/composables/useSpaceChanges';
import { canChange } from '@/lib/projects';

/** A plan as the list pages get it. */
export type ListedPlan = {
    ref_id: string;
    title: string;
    storeys: number;
    rooms: number;
    walls: number;
    updated_at: string;
    edited_by: string | null;
};

/** Whether this space's plans may be changed, and the New dialog's open. */
export function useListedPlans() {
    useSpaceChanges(['boards'], ['plans', 'previews']);

    const editable = canChange();
    const making = ref(false);

    // Opened from New elsewhere: asked straight away
    onMounted(() => {
        if (
            editable &&
            new URLSearchParams(window.location.search).has('new')
        ) {
            making.value = true;
        }
    });

    return { editable, making };
}
