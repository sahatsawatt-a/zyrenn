<script setup lang="ts">
import { ChevronRight } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { Input } from '@/components/ui/input';
import NumberField from '@/components/common/NumberField.vue';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import type { NodeType, StepNode } from '@/features/workflow/types';

// What is seldom changed in a step's settings, under "More": the key
// formulas know it by (kept only once it is one a formula can name), what
// a failure does and how it is tried again, and for a trigger how many of
// its runs go at once.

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
const more = ref(
    props.step.onError !== 'stop' ||
        props.step.retries !== undefined ||
        props.step.retryWait !== undefined ||
        props.step.atOnce !== undefined,
);

// Whether it keeps to the usual tries, or was told otherwise
const ownTries = computed(() => props.step.retries !== undefined);

const setOwnTries = (on: boolean) =>
    emit('update', {
        retries: on ? 2 : undefined,
        retryWait: on ? 30 : undefined,
    });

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

            <div v-if="type?.trigger" class="grid grid-cols-1 gap-2">
                <Label class="flex items-center gap-2">
                    <Switch
                        :model-value="step.atOnce !== undefined"
                        :disabled="!editable"
                        data-test="step-at-once-on"
                        @update:model-value="
                            emit('update', { atOnce: $event ? 1 : undefined })
                        "
                    />
                    Limit how many runs go at once
                </Label>
                <label
                    v-if="step.atOnce !== undefined"
                    class="grid gap-1 text-xs font-medium"
                >
                    At most
                    <NumberField
                        :model-value="step.atOnce"
                        label="At most"
                        :min="1"
                        :max="100"
                        unit="at once"
                        compact
                        :disabled="!editable"
                        data-test="step-at-once"
                        @update:model-value="
                            emit('update', { atOnce: $event ?? 1 })
                        "
                    />
                </label>
                <p class="text-muted-foreground text-xs">
                    One more waits, queued, and starts in the order it came when
                    one ends. A run waiting on a delay or a person still counts.
                    Left off, every run starts at once.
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
                        {
                            value: 'branch',
                            label: 'Take its error path',
                        },
                    ]"
                    :disabled="!editable"
                    @update:model-value="
                        emit('update', {
                            onError:
                                $event === 'continue' || $event === 'branch'
                                    ? $event
                                    : 'stop',
                            // Only a step with an error path is told of taking it
                            ...($event === 'branch'
                                ? {}
                                : { errorAlert: undefined }),
                        })
                    "
                />
                <p
                    v-if="step.onError === 'branch'"
                    class="text-muted-foreground text-xs"
                    data-error-path-help
                >
                    A red way out appears on the step, called “on error”. Draw a
                    line from it to what should run when the step has failed,
                    after any tries. Those steps read
                    <code class="text-foreground">input.message</code>,
                    <code class="text-foreground">input.step</code> and
                    <code class="text-foreground">input.attempt</code>. The run
                    then goes on, and counts as succeeded unless a step on that
                    way fails too.
                </p>
                <template v-if="step.onError === 'branch'">
                    <Label class="flex items-center gap-2">
                        <Switch
                            :model-value="step.errorAlert === true"
                            :disabled="!editable"
                            data-test="step-error-alert"
                            @update:model-value="
                                emit('update', {
                                    errorAlert: $event ? true : undefined,
                                })
                            "
                        />
                        Also tell me, as for a failed run
                    </Label>
                    <p class="text-muted-foreground text-xs">
                        A message in your
                        <span class="text-foreground">Workflow alerts</span>
                        chat names the step and what went wrong. Not for runs
                        you start by hand.
                    </p>
                </template>
            </div>

            <div v-if="!type?.trigger" class="grid grid-cols-1 gap-2">
                <Label class="flex items-center gap-2">
                    <Switch
                        :model-value="ownTries"
                        :disabled="!editable"
                        data-test="step-own-tries"
                        @update:model-value="setOwnTries"
                    />
                    Set how it tries again
                </Label>
                <div v-if="ownTries" class="grid grid-cols-2 gap-2">
                    <label class="grid gap-1 text-xs font-medium">
                        Tries again
                        <NumberField
                            :model-value="step.retries ?? 2"
                            label="Tries again"
                            :min="0"
                            :max="10"
                            unit="times"
                            compact
                            :disabled="!editable"
                            data-test="step-retries"
                            @update:model-value="
                                emit('update', { retries: $event ?? 0 })
                            "
                        />
                    </label>
                    <label class="grid gap-1 text-xs font-medium">
                        Waits between
                        <NumberField
                            :model-value="step.retryWait ?? 30"
                            label="Waits between"
                            :min="1"
                            :max="3600"
                            unit="s"
                            compact
                            :disabled="!editable"
                            data-test="step-retry-wait"
                            @update:model-value="
                                emit('update', { retryWait: $event ?? 1 })
                            "
                        />
                    </label>
                </div>
                <p class="text-muted-foreground text-xs">
                    Only when trouble may pass, such as a service that’s busy or
                    can’t be reached. A service saying how long to wait comes
                    first. Left off, it tries twice more, waiting longer each
                    time.
                </p>
            </div>
        </div>
    </div>
</template>
