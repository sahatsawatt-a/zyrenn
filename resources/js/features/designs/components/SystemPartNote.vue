<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { computed } from 'vue';
import { symbolOf } from '@/features/boards/circuit/symbols';
import { filledNames } from '@/features/circuits/edits';
import { index as partsPage } from '@/routes/parts';

// Over a design that is one of the system's own, as an admin changes it:
// what it is, that a change is for everyone, the names a part's value
// colours, and a way to its page among the parts.

// The system's own design it stands in for: "system:aa_cell", "model:bb_led"
const props = defineProps<{ system: string }>();

const systemPart = computed(() => {
    const name = props.system;
    const part = name.startsWith('model:') ? name.slice(6) : null;

    return {
        what: part
            ? `3D model of the ${symbolOf(part)?.label ?? part}`
            : `${name.slice(7).replace(/_/g, ' ')} design`,
        fills: part ? filledNames(part) : [],
        // Its page among the parts: the part it is the 3D model of, or itself
        key: part ?? name,
    };
});
</script>

<template>
    <!-- The system's own: changed here, changed for everyone -->
    <p
        class="rounded-md border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100"
        data-test="design-system"
    >
        The system's own {{ systemPart.what }}: what is saved here is what the
        app draws for everyone.
        <template v-if="systemPart.fills.length">
            Parts named {{ systemPart.fills.join(', ') }} take their colours
            from the part's value.
        </template>
        <Link :href="partsPage(systemPart.key)" class="font-medium underline">
            Its page in Parts
        </Link>
    </p>
</template>
