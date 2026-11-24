import { useDebounceFn } from '@vueuse/core';
import { ref, watch } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';

// A picker's list found by what is typed: asked for as it opens and a moment
// after each keystroke, what goes wrong said in a toast. The design and the
// exercise pickers.
export function useSearchedList<T>(
    open: Ref<boolean>,
    find: (query: string) => Promise<T[]>,
) {
    const items = ref([]) as Ref<T[]>;
    const loading = ref(false);
    const query = ref('');

    const load = async () => {
        loading.value = true;

        try {
            items.value = await find(query.value.trim());
        } catch (error) {
            toast.error((error as Error).message);
        } finally {
            loading.value = false;
        }
    };

    const later = useDebounceFn(load, 250);
    watch(query, () => void later());
    watch(open, (now) => now && void load(), { immediate: true });

    return { items, loading, query };
}
