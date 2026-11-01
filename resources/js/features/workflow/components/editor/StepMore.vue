<script setup lang="ts">
import { ChevronRight } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import type { NodeType, StepNode } from '@/features/workflow/types';

// What is seldom changed in a step's settings, under "More": the key
// formulas know it by (kept only once it is one a formula can name) and
// what a failure does.

const props = defineProps<{
    step: StepNode;
    type?: NodeType;
    editable: boolean;
    // Keys of the other steps, which this one's can't be
    takenKeys: Set<string>;
}>();

const emit = defineEmits<{ update: [patch: Partial<StepNode>] }>();

const key = ref(props.step.key);
watch(
    () => props.step.key,
    (value) => (key.value = value),
);

const keyProblem = computed(() => {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key.value)) {
        return 'Lowercase letters, digits and _, starting with a letter.';
    }

    return props.takenKeys.has(key.value) ? 'Another step has this key.' : '';
});

// Seldom changed, so folded away -- unless it already says something unusual
const more = ref(props.step.onError === 'continue');

function changeKey(value: string) {
    key.value = value;

    if (!keyProblem.value) {
        emit('update', { key: value });
    }
}
</script>

<template>
    <div class="border-t pt-3">
        <button
            type="button"
            class="text-muted-foreground hover:text-foreground flex w-full items-center gap-1 text-xs font-medium"
            :aria-expanded="more"
            data-more-settings
            @click="more = !more"
        >
            <ChevronRight
                class="size-3.5 transition-transform"
                :class="{ 'rotate-90': more }"
            />
            More
            <code class="ml-auto font-normal">{{ key }}</code>
        </button>

        <div v-if="more || keyProblem" class="mt-4 space-y-5">
            <div class="grid grid-cols-1 gap-2">
                <Label for="step-key">Key</Label>
                <Input
                    id="step-key"
                    :model-value="key"
                    class="font-mono text-xs"
                    :disabled="!editable"
                    maxlength="40"
                    @update:model-value="changeKey(String($event))"
                />
                <p v-if="keyProblem" class="text-destructive text-xs">
                    {{ keyProblem }}
                </p>
                <p v-else class="text-muted-foreground text-xs">
                    Later steps read its output as
                    <code class="text-foreground">node("{{ key }}")</code>.
                </p>
            </div>

            <div v-if="!type?.trigger" class="grid grid-cols-1 gap-2">
                <Label for="step-on-error">If it fails</Label>
                <PickOne
                    id="step-on-error"
                    :model-value="step.onError"
                    :options="[
                        { value: 'stop', label: 'Stop the run' },
                        {
                            value: 'continue',
                            label: 'Carry on, passing on what went wrong',
                        },
                    ]"
                    :disabled="!editable"
                    @update:model-value="
                        emit('update', {
                            onError:
                                $event === 'continue' ? 'continue' : 'stop',
                        })
                    "
                />
            </div>
        </div>
    </div>
</template>
