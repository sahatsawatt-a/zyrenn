import { computed, nextTick, ref, watch } from 'vue';
import type { Ref } from 'vue';
import { VIEW_SETS } from '@/components/model/views';
import type { ViewName } from '@/components/model/views';
import type DesignPreview from '../components/DesignPreview.vue';
import type { DesignPlan } from './useDesign';

// A design in Preview, looked at: turned by hand, or seen from several sides
// at once, those views drawn again whenever what they show changes.

/** Turned by hand, or seen from several sides at once. */
export type Look = 'turn' | 'four' | 'six';

export function usePreviewViews(
    preview: Readonly<Ref<InstanceType<typeof DesignPreview> | null>>,
    plan: DesignPlan,
    previewing: Ref<boolean>,
    showHoles: Ref<boolean>,
) {
    const look = ref<Look>('turn');
    const pictures = ref<Record<string, string>>({});
    const viewNames = computed<ViewName[]>(() =>
        look.value === 'turn' ? [] : VIEW_SETS[look.value],
    );

    /** The views drawn again: the design or its holes changed, or more views asked for. */
    const drawViews = async () => {
        if (!previewing.value || look.value === 'turn') {
            return;
        }

        // Once the preview has drawn what changed
        await nextTick();
        requestAnimationFrame(() => {
            pictures.value = preview.value?.views(viewNames.value, 480) ?? {};
        });
    };

    watch(
        [
            previewing,
            look,
            () => plan.built.value,
            showHoles,
            () => plan.read.value.settings.color,
        ],
        drawViews,
        { flush: 'post' },
    );

    /** A view picked from the several: looked at from there, to turn by hand. */
    const lookFrom = async (name: ViewName) => {
        look.value = 'turn';
        await nextTick();
        preview.value?.lookFrom(name);
    };

    return { look, pictures, viewNames, lookFrom };
}
