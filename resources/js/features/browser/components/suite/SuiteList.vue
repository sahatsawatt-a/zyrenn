<script setup lang="ts">
import {
    CircleCheck,
    CircleDashed,
    CircleStop,
    CircleX,
    Loader2,
    Plus,
    Search,
} from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import RunBars from '../../RunBars.vue';
import { ago } from '../../time';
import type { SuiteSummary } from '../../types';

// The suites of a space, each with how its last runs went; found by name
// once there are more than a few, and a new one made.

const props = defineProps<{
    summaries: SuiteSummary[];
    // The suite open now
    current?: string;
    canChange: boolean;
}>();
const emit = defineEmits<{ choose: [summary: SuiteSummary]; new: [] }>();

const find = ref('');
const shownSuites = computed(() =>
    props.summaries.filter((one) =>
        one.title.toLowerCase().includes(find.value.trim().toLowerCase()),
    ),
);
</script>

<template>
    <aside class="space-y-2">
        <div class="flex gap-2">
            <div v-if="summaries.length > 5" class="relative flex-1">
                <Search
                    class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
                />
                <Input
                    v-model="find"
                    placeholder="Find a suite"
                    class="h-8 pl-8 text-sm"
                    aria-label="Find a suite"
                />
            </div>
            <Button
                v-if="canChange"
                :variant="summaries.length ? 'outline' : 'default'"
                size="sm"
                :class="summaries.length > 5 ? '' : 'w-full'"
                data-test="suite-new"
                @click="emit('new')"
            >
                <Plus /> New suite
            </Button>
        </div>
        <ul
            v-if="summaries.length"
            class="bg-card divide-y overflow-hidden rounded-xl border"
            data-test="suite-list"
        >
            <li v-for="one in shownSuites" :key="one.ref_id">
                <button
                    type="button"
                    class="hover:bg-accent/50 flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm transition-colors"
                    :class="{
                        'bg-accent': one.ref_id === current,
                    }"
                    data-test="suite-row"
                    @click="emit('choose', one)"
                >
                    <CircleCheck
                        v-if="one.last === 'passed'"
                        class="size-4 shrink-0 text-emerald-600"
                    />
                    <CircleX
                        v-else-if="one.last === 'failed'"
                        class="size-4 shrink-0 text-red-600"
                    />
                    <CircleStop
                        v-else-if="one.last === 'stopped'"
                        class="text-muted-foreground size-4 shrink-0"
                    />
                    <Loader2
                        v-else-if="one.last"
                        class="size-4 shrink-0 animate-spin text-sky-600"
                    />
                    <CircleDashed
                        v-else
                        class="text-muted-foreground size-4 shrink-0"
                    />
                    <span class="min-w-0 flex-1">
                        <span class="block truncate font-medium">{{
                            one.title
                        }}</span>
                        <span class="text-muted-foreground block text-xs"
                            >{{ one.checks }}
                            {{ one.checks === 1 ? 'check' : 'checks' }}
                            <template v-if="one.last_at"
                                >· {{ ago(one.last_at) }}</template
                            ></span
                        >
                    </span>
                    <RunBars
                        v-if="one.recent?.length"
                        :states="one.recent"
                        :places="6"
                        class="shrink-0"
                    />
                </button>
            </li>
        </ul>
        <p
            v-else
            class="text-muted-foreground rounded-xl border border-dashed p-4 text-center text-sm"
        >
            No suites here yet. A suite holds the checks of one site.
        </p>
    </aside>
</template>
