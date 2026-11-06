<script setup lang="ts">
import FoldSection from '@/components/common/FoldSection.vue';
import RangeField from '@/components/common/RangeField.vue';
import Tip from '@/components/common/Tip.vue';
import { Switch } from '@/components/ui/switch';
import type { BodyRules } from '@/features/animation/person';

// The Animation tab's "Body": how the person's body holds itself, folded away
// until wanted. Each change is sent as new rules, never the old ones changed.
// How a hand opens and a forearm turns are keyed on the timeline, not here.

const props = defineProps<{
    rules: BodyRules;
    /** Joints stop where a real body's would. */
    limits: boolean;
}>();
const emit = defineEmits<{
    /** The rules with one of them changed. */
    'update:rules': [rules: BodyRules];
    'update:limits': [on: boolean];
}>();

const set = <K extends keyof BodyRules>(key: K, value: BodyRules[K]) =>
    emit('update:rules', { ...props.rules, [key]: value });

// A whole number from 0 to 100, whatever the slider says
const curl = (value: number) =>
    set('curl', Math.min(100, Math.max(0, Math.round(value || 0))));
</script>

<template>
    <FoldSection title="Body" data-test="lab-anim-body">
        <div class="grid gap-2 py-1 text-xs">
            <label class="flex items-center gap-2">
                <Switch
                    :model-value="rules.guard"
                    data-test="lab-anim-guard"
                    @update:model-value="set('guard', $event)"
                />
                <Tip text="Arms stop at the body instead of going through it">
                    <span>Keep arms out of the body</span>
                </Tip>
            </label>
            <label class="flex items-center gap-2">
                <Switch
                    :model-value="rules.rhythm"
                    data-test="lab-anim-rhythm"
                    @update:model-value="set('rhythm', $event)"
                />
                <Tip text="The collarbone rises and comes forward with the arm">
                    <span>Shoulder moves with the arm</span>
                </Tip>
            </label>
            <div class="grid gap-1">
                <Tip
                    text="How curled a resting hand is: 0 straight, 100 relaxed"
                >
                    <span class="w-fit">Hand at rest: curl</span>
                </Tip>
                <RangeField
                    :model-value="rules.curl"
                    label="Hand at rest: curl"
                    data-test="lab-anim-curl"
                    @update:model-value="curl"
                />
            </div>
            <label class="flex items-center gap-2">
                <Switch
                    :model-value="limits"
                    data-test="lab-anim-limits"
                    @update:model-value="emit('update:limits', $event)"
                />
                <Tip text="Each joint stops where a real body's would">
                    <span>Real joint limits</span>
                </Tip>
            </label>
        </div>
    </FoldSection>
</template>
