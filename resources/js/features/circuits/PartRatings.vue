<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { computed, ref } from 'vue';
import { symbolOf } from '@/features/boards/circuit/symbols';
import { RECORDS_BY_ID, ratingsOf } from './catalogue';
import { index as partsPage } from '@/routes/parts';
import { builtAs } from './fromDiagram';

// What a part is rated for, from its record (resources/parts): the first few
// lines, the rest a click away. `symbol` is a breadboard part, a system part
// ("system:aa_cell") or a schematic's symbol, which shows what an ordinary
// one of its kind is good for: the part it, with its value, is built as on
// a breadboard -- "battery 9V" a 9 V battery, "npn TIP120" a TIP120.
const props = defineProps<{ symbol: string; value?: string }>();

const SHOWN = 3;

const found = computed(() => {
    if (RECORDS_BY_ID[props.symbol]) {
        return { id: props.symbol, own: true };
    }

    const symbol = symbolOf(props.symbol);
    const id = symbol ? builtAs(symbol, props.value ?? '') : null;

    return id && RECORDS_BY_ID[id] ? { id, own: false } : null;
});
const ratings = computed(() =>
    found.value ? ratingsOf(found.value.id, props.value ?? '') : [],
);
const all = ref(false);
const rows = computed(() =>
    all.value ? ratings.value : ratings.value.slice(0, SHOWN),
);
const more = computed(() => ratings.value.length - SHOWN);
const heading = computed(() =>
    found.value?.own
        ? 'Rated'
        : `Rated, as an ordinary ${(RECORDS_BY_ID[found.value?.id ?? '']?.label ?? '').toLowerCase()}`,
);
</script>

<template>
    <section
        v-if="found && ratings.length"
        class="space-y-1 text-xs"
        data-test="part-ratings"
    >
        <h4 class="text-muted-foreground text-[0.6875rem]">{{ heading }}</h4>
        <dl class="space-y-0.5">
            <div
                v-for="row in rows"
                :key="row.label"
                class="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-1.5"
            >
                <dt class="text-muted-foreground">{{ row.label }}</dt>
                <dd>{{ row.value }}</dd>
            </div>
        </dl>
        <button
            v-if="more > 0"
            type="button"
            class="text-muted-foreground hover:text-foreground text-[0.6875rem] underline-offset-2 hover:underline"
            data-test="part-ratings-more"
            @click="all = !all"
        >
            {{ all ? 'Fewer' : `${more} more` }}
        </button>
        <!-- Everything about it, in one place -->
        <Link
            :href="partsPage(found.id)"
            class="text-muted-foreground hover:text-foreground block text-[0.6875rem] underline-offset-2 hover:underline"
            data-test="part-ratings-page"
        >
            All about it in Parts
        </Link>
    </section>
</template>
