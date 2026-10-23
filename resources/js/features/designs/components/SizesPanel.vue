<script setup lang="ts">
import { Plus, SlidersHorizontal, Trash2 } from '@lucide/vue';
import { computed, nextTick, ref } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import Tip from '@/components/common/Tip.vue';
import type { DesignPlan } from '../composables/useDesign';
import { written } from '../lang/edit';
import { KEYWORDS, SIZE_NAME } from '../lang/parse';
import type { SizeLine } from '../lang/parse';
import FormulaField from './FormulaField.vue';
import type { SizeChoice } from './FormulaField.vue';

// The design's sizes (its "let" lines): each named, a number or a formula of
// the sizes above it, and given a slider when it has a range. Renamed, every
// formula that uses it follows; taken away only once nothing does.
const props = defineProps<{ plan: DesignPlan; editable: boolean }>();

const sizes = computed(() => props.plan.read.value.sizes);
const worked = computed(
    () =>
        new Map(props.plan.worked.value.sizes.map((size) => [size.name, size])),
);
/** The sizes a size's formula may use: those above it, each with its value. */
const above = (at: number): SizeChoice[] =>
    sizes.value.slice(0, at).map((size) => ({
        name: size.name,
        value: worked.value.get(size.name)?.value ?? null,
    }));
const every = computed(() => sizes.value.map((size) => size.name));

const set = (name: string, change: (size: SizeLine) => void) =>
    props.plan.changeSize(name, (line) => {
        change(line);

        return line;
    });

// ---- names ----

const naming = ref<Record<string, string>>({});
const nameProblem = ref<Record<string, string>>({});

const rename = (name: string) => {
    const now = (naming.value[name] ?? name).trim();

    if (now === name) {
        nameProblem.value[name] = '';

        return;
    }

    const wrong = !SIZE_NAME.test(now)
        ? 'Letters, digits and _, starting with a letter'
        : KEYWORDS.includes(now)
          ? `"${now}" is a word the text reads by`
          : every.value.includes(now)
            ? `"${now}" is taken`
            : '';
    nameProblem.value[name] = wrong;

    if (!wrong) {
        delete naming.value[name];
        props.plan.renameSize(name, now);
    }
};

// ---- a slider ----

/** A slider for a size: from nought (or half) to twice what it is now. */
const slide = (size: SizeLine, on: boolean) =>
    set(size.name, (line) => {
        if (!on) {
            line.from = line.to = line.step = null;

            return;
        }

        const now = worked.value.get(size.name)?.value ?? 10;
        line.from = written(now > 0 ? 0 : now * 2);
        line.to = written(now > 0 ? Math.max(1, now * 2) : 0);
    });

const add = async () => {
    const name = props.plan.newSize();
    await nextTick();
    document
        .querySelector<HTMLInputElement>(`[data-size-name="${name}"]`)
        ?.select();
};
</script>

<template>
    <div class="space-y-3" data-test="sizes-panel">
        <p
            v-if="!sizes.length"
            class="text-muted-foreground text-sm md:text-xs"
        >
            Sizes are numbers with names, used by the parts: change one and
            every part that uses it follows.
        </p>

        <div
            v-for="(size, at) in sizes"
            :key="size.line"
            class="space-y-1.5"
            :data-test="`size-row-${size.name}`"
        >
            <div class="flex items-end gap-2">
                <label class="w-24 shrink-0">
                    <span
                        class="text-muted-foreground mb-0.5 block text-xs md:text-[11px]"
                        >Name</span
                    >
                    <input
                        :value="naming[size.name] ?? size.name"
                        class="bg-background h-10 w-full rounded-md border px-2 font-mono text-base outline-none focus:ring-2 focus:ring-[var(--ring)] md:h-8 md:text-xs"
                        :class="{
                            'border-destructive': nameProblem[size.name],
                        }"
                        :readonly="!editable"
                        spellcheck="false"
                        :aria-label="`${size.name}: its name`"
                        :data-size-name="size.name"
                        @input="
                            naming[size.name] = (
                                $event.target as HTMLInputElement
                            ).value
                        "
                        @keydown.enter.prevent="rename(size.name)"
                        @blur="rename(size.name)"
                    />
                </label>
                <FormulaField
                    class="min-w-0 flex-1"
                    :model-value="size.value"
                    label="Value"
                    :sizes="above(at)"
                    :value="worked.get(size.name)?.value"
                    :disabled="!editable"
                    :data-test="`size-value-${size.name}`"
                    @update:model-value="
                        set(size.name, (line) => (line.value = $event))
                    "
                />
                <Tip :text="size.from !== null ? 'No slider' : 'A slider'">
                    <button
                        type="button"
                        class="size-icon"
                        :class="{ 'is-on': size.from !== null }"
                        :aria-label="
                            size.from !== null
                                ? `${size.name}: no slider`
                                : `${size.name}: a slider`
                        "
                        :aria-pressed="size.from !== null"
                        :disabled="!editable"
                        :data-test="`size-slider-${size.name}`"
                        @click="slide(size, size.from === null)"
                    >
                        <SlidersHorizontal class="size-3.5" />
                    </button>
                </Tip>
                <Tip
                    :text="
                        plan.usesOf(size.name)
                            ? `Used by ${plan.usesOf(size.name)} ${plan.usesOf(size.name) === 1 ? 'line' : 'lines'}: change those first`
                            : 'Take it away'
                    "
                >
                    <span class="inline-flex">
                        <button
                            type="button"
                            class="size-icon"
                            :aria-label="`Take ${size.name} away`"
                            :disabled="!editable || plan.usesOf(size.name) > 0"
                            :data-test="`size-delete-${size.name}`"
                            @click="plan.removeSize(size.name)"
                        >
                            <Trash2 class="size-3.5" />
                        </button>
                    </span>
                </Tip>
            </div>
            <p
                v-if="nameProblem[size.name]"
                class="text-destructive text-xs md:text-[11px]"
                role="alert"
            >
                {{ nameProblem[size.name] }}
            </p>

            <!-- Its slider, and where it runs -->
            <div
                v-if="size.from !== null && worked.get(size.name)?.range"
                class="bg-muted/40 space-y-2 rounded-md p-2"
            >
                <RangeField
                    :model-value="worked.get(size.name)!.value"
                    :label="size.name"
                    :min="worked.get(size.name)!.range!.from"
                    :max="worked.get(size.name)!.range!.to"
                    :step="worked.get(size.name)!.range!.step"
                    :disabled="!editable"
                    :data-test="`size-${size.name}`"
                    @update:model-value="plan.slide(size.name, $event)"
                />
                <div class="grid grid-cols-3 gap-2">
                    <FormulaField
                        :model-value="size.from ?? ''"
                        label="From"
                        :sizes="above(at)"
                        :disabled="!editable"
                        @update:model-value="
                            set(size.name, (line) => (line.from = $event))
                        "
                    />
                    <FormulaField
                        :model-value="size.to ?? ''"
                        label="To"
                        :sizes="above(at)"
                        :disabled="!editable"
                        @update:model-value="
                            set(size.name, (line) => (line.to = $event))
                        "
                    />
                    <FormulaField
                        :model-value="size.step ?? ''"
                        label="Step"
                        :sizes="above(at)"
                        optional
                        :placeholder="
                            String(worked.get(size.name)!.range!.step)
                        "
                        :disabled="!editable"
                        @update:model-value="
                            set(
                                size.name,
                                (line) => (line.step = $event || null),
                            )
                        "
                    />
                </div>
            </div>
        </div>

        <button
            v-if="editable"
            type="button"
            class="text-muted-foreground hover:text-foreground inline-flex min-h-9 items-center gap-1 text-sm md:min-h-0 md:text-xs"
            data-test="size-add"
            @click="add"
        >
            <Plus class="size-3.5" /> A size
        </button>
    </div>
</template>

<style scoped>
.size-icon {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: var(--radius-md);
    color: var(--muted-foreground);
}
@media (min-width: 768px) {
    .size-icon {
        width: 2rem;
        height: 2rem;
    }
}
.size-icon:hover:not(:disabled) {
    color: var(--foreground);
    background-color: var(--accent);
}
.size-icon:disabled {
    opacity: 0.35;
}
.size-icon.is-on {
    color: var(--primary);
}
</style>
