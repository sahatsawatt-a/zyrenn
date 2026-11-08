<script setup lang="ts">
import {
    Check,
    ChevronLeft,
    ChevronRight,
    LayoutGrid,
    ListChecks,
} from '@lucide/vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import CodeEditor from '@/components/common/CodeEditor.vue';
import { Button } from '@/components/ui/button';
import type { Item } from '@/features/boards/model/items';
import { checkAgainst, diagramKept, guideSteps } from './guide';
import type { Checked, GuideStep } from './guide';

// The circuit as steps to build it by on a real bench, one at a time, each
// lit up on the board; and the breadboard checked against the diagram it was
// built from -- or one pasted in -- for a circuit wired by hand.
const props = defineProps<{ items: Item[] }>();

const emit = defineEmits<{
    step: [step: GuideStep | null];
    // Its parts and wires laid out again from the diagram kept
    relay: [];
}>();

const steps = computed(() => guideSteps(props.items));
const at = ref(0);
const step = computed(
    () => steps.value[Math.min(at.value, steps.value.length - 1)],
);

watch(step, (now) => emit('step', now ?? null), { immediate: true });
onBeforeUnmount(() => emit('step', null));

const kept = computed(() => diagramKept(props.items));
const pasted = ref('');
const checked = ref<Checked | null>(null);

const check = () => {
    const against = kept.value || pasted.value;

    checked.value = against.trim()
        ? checkAgainst(props.items, against)
        : { error: 'Paste the circuit as text to check against.' };
};

// Checked again as it changes, once asked
watch(
    () => props.items,
    () => checked.value && check(),
);
</script>

<template>
    <div class="space-y-3" data-test="wiring-guide">
        <template v-if="step">
            <div class="flex items-center gap-2">
                <span class="text-muted-foreground flex-1 text-xs">
                    Step {{ at + 1 }} of {{ steps.length }}
                </span>
                <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label="The step before"
                    :disabled="at === 0"
                    data-test="guide-back"
                    @click="at -= 1"
                >
                    <ChevronLeft />
                </Button>
                <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label="The next step"
                    :disabled="at >= steps.length - 1"
                    data-test="guide-next"
                    @click="at += 1"
                >
                    <ChevronRight />
                </Button>
            </div>
            <p class="leading-snug" data-test="guide-step">{{ step.text }}</p>
        </template>
        <p v-else class="text-muted-foreground text-xs">
            Put a breadboard and its parts on, and the steps to build it come
            here.
        </p>

        <div class="space-y-2 border-t pt-3">
            <template v-if="!kept">
                <p class="text-muted-foreground text-[11px]">
                    To check it, paste or write the circuit as text: R1: 220,
                    D1: led…
                </p>
                <CodeEditor
                    v-model="pasted"
                    language="circuit"
                    label="The circuit to check against, as text"
                    :height="96"
                    data-test="guide-diagram"
                />
            </template>
            <Button
                variant="outline"
                size="sm"
                class="w-full"
                data-test="guide-check"
                @click="check"
            >
                <ListChecks />
                {{ kept ? 'Check against its diagram' : 'Check against this' }}
            </Button>
            <Button
                v-if="kept"
                variant="ghost"
                size="sm"
                class="w-full"
                data-test="guide-relay"
                @click="emit('relay')"
            >
                <LayoutGrid />
                Lay it out again
            </Button>
            <template v-if="checked">
                <p
                    v-if="'error' in checked"
                    class="text-xs text-red-600"
                    data-test="guide-checked"
                >
                    {{ checked.error }}
                </p>
                <p
                    v-else-if="checked.ok"
                    class="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400"
                    data-test="guide-checked"
                >
                    <Check class="size-3.5" /> It is wired as the diagram says.
                </p>
                <ul
                    v-else
                    class="list-disc space-y-1 pl-4 text-xs text-amber-800 dark:text-amber-300"
                    data-test="guide-checked"
                >
                    <li v-for="(difference, n) in checked.differences" :key="n">
                        {{ difference }}
                    </li>
                </ul>
            </template>
        </div>
    </div>
</template>
