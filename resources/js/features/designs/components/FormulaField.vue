<script setup lang="ts">
import {
    ChevronDown,
    ChevronUp,
    Sigma,
    SquareFunction,
    Variable,
    X,
} from '@lucide/vue';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { toast } from 'vue-sonner';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { compile } from '@/features/notes/plot/expression';
import type { DesignPlan } from '../composables/useDesign';
import { closestName, quickMaths, written } from '../lang/edit';
import { formulaProblem } from '../lang/parse';

// One of a design's numbers in the builder, made so it hardly needs typing
// (#101): a number is a stepper -- its buttons, the arrow keys, or its label
// dragged sideways; a size is picked from a list and shown as a chip, as are
// the sizes in a formula; quick maths (twice, half, plus or minus a size)
// writes the formula; and a number can be made a size of its own, the other
// fields with the same number offered it too. Typed, a formula suggests the
// sizes as it goes and offers the name meant for a slip. Whatever is chosen
// is written into the text as the language reads it, and only once it reads.
export type SizeChoice = { name: string; value: number | null };

const props = defineProps<{
    modelValue: string;
    label: string;
    /** The design's sizes a formula here may use, with what each is now. */
    sizes: SizeChoice[];
    /** What it comes to now, shown beside a formula. */
    value?: number | null;
    /** Left empty, it is taken away (an option), rather than wrong. */
    optional?: boolean;
    placeholder?: string;
    disabled?: boolean;
    /** How much a step moves it. */
    step?: number;
    /** The design, for "Make this a size"; without it, not offered. */
    plan?: DesignPlan;
    /** What a size made from it is called, when not after its label. */
    hint?: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const id = useId();
const input = ref<HTMLInputElement>();
const text = ref(props.modelValue);
const problem = ref('');
const focused = ref(false);
const menuOpen = ref(false);
const suggestionsOpen = ref(false);

watch(
    () => props.modelValue,
    (now) => {
        if (!focused.value) {
            text.value = now;
        }

        problem.value = '';
    },
);

const names = computed(() => props.sizes.map((size) => size.name));
const isNumber = (value: string) =>
    value.trim() !== '' && Number.isFinite(Number(value));
const numeric = computed(() => isNumber(text.value) || text.value === '');
const stepBy = computed(() => props.step ?? 1);

// ---- what is shown when it isn't being typed in ----

/** The formula in pieces: each size a chip, the rest as written. */
const pieces = computed(() =>
    props.modelValue
        .split(/([A-Za-z_]\w*)/)
        .filter((piece) => piece !== '')
        .map((piece) => ({
            text: piece,
            size: props.sizes.find((size) => size.name === piece),
        })),
);

/** Shown as chips: a size, or a formula, while it isn't being typed in. */
const pretty = computed(
    () =>
        !focused.value &&
        !isNumber(props.modelValue) &&
        props.modelValue !== '',
);

// What a formula comes to; a size alone says its value in its chip
const worked = computed(() =>
    props.value !== undefined &&
    props.value !== null &&
    pretty.value &&
    pieces.value.length > 1
        ? `= ${Number(props.value.toPrecision(4))}`
        : '',
);

const shown = (value: number | null) =>
    value === null ? '' : String(Number(value.toPrecision(4)));

// ---- writing it ----

const write = (now: string): boolean => {
    const kept = now.trim();

    if (kept === props.modelValue.trim()) {
        problem.value = '';
        text.value = props.modelValue;

        return true;
    }

    if (kept === '' && props.optional) {
        problem.value = '';
        emit('update:modelValue', '');

        return true;
    }

    const wrong = formulaProblem(kept, new Set(names.value));

    if (wrong) {
        problem.value = wrong;

        return false;
    }

    problem.value = '';
    text.value = kept;
    emit('update:modelValue', kept);

    return true;
};

const commit = () => {
    focused.value = false;
    suggestionsOpen.value = false;
    write(text.value);
};

const undo = () => {
    text.value = props.modelValue;
    commit();
};

const edit = async () => {
    if (props.disabled) {
        return;
    }

    focused.value = true;
    text.value = props.modelValue;
    await nextTick();
    input.value?.focus();
    input.value?.select();
};

// ---- stepped: buttons, keys, and the label dragged ----

const nudge = (by: number, size = stepBy.value) => {
    if (!numeric.value || props.disabled) {
        return;
    }

    write(written(Number(text.value || 0) + by * size));
};

const key = (event: KeyboardEvent, by: number) => {
    if (!isNumber(text.value)) {
        return;
    }

    event.preventDefault();
    nudge(
        by,
        event.altKey
            ? stepBy.value / 10
            : event.shiftKey
              ? stepBy.value * 10
              : stepBy.value,
    );
};

/** The label dragged sideways: a step for every 6 px, written as it goes. */
let drag: { x: number; from: number; last: number } | null = null;

const startDrag = (event: PointerEvent) => {
    if (!isNumber(props.modelValue) || props.disabled) {
        return;
    }

    drag = { x: event.clientX, from: Number(props.modelValue), last: 0 };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
};

const moveDrag = (event: PointerEvent) => {
    if (!drag) {
        return;
    }

    const steps = Math.round((event.clientX - drag.x) / 6);

    if (steps !== drag.last) {
        drag.last = steps;
        write(written(drag.from + steps * stepBy.value));
    }
};

const endDrag = () => (drag = null);

// ---- sizes suggested as a formula is typed, and a slip caught ----

/** The name being typed, before the cursor. */
const typing = computed(() => /[A-Za-z_]\w*$/.exec(text.value)?.[0] ?? '');

const suggestions = computed(() =>
    typing.value
        ? props.sizes
              .filter(
                  (size) =>
                      size.name
                          .toLowerCase()
                          .startsWith(typing.value.toLowerCase()) &&
                      size.name !== typing.value,
              )
              .slice(0, 5)
        : [],
);

const typed = () => {
    suggestionsOpen.value = true;
    problem.value = '';
};

const complete = (name: string) => {
    text.value =
        text.value.slice(0, text.value.length - typing.value.length) + name;
    suggestionsOpen.value = false;
    input.value?.focus();
};

const tab = (event: KeyboardEvent) => {
    if (suggestionsOpen.value && suggestions.value.length) {
        event.preventDefault();
        complete(suggestions.value[0].name);
    }
};

/** A name typed that is no size, and the size it was likely meant to be. */
const slip = computed(() => {
    if (!focused.value && !problem.value) {
        return null;
    }

    let used: string[] = [];

    try {
        used = compile(text.value).names;
    } catch {
        return null;
    }

    const unknown = used.find(
        (name) =>
            !names.value.includes(name) &&
            // Still being typed, and some size starts so
            !(name === typing.value && suggestions.value.length),
    );
    const meant = unknown ? closestName(unknown, names.value) : null;

    return unknown && meant ? { unknown, meant } : null;
});

const takeMeant = () => {
    if (!slip.value) {
        return;
    }

    const { unknown, meant } = slip.value;
    focused.value = false;
    suggestionsOpen.value = false;
    write(
        text.value.replace(
            new RegExp(`(?<![\\w])${unknown}(?![\\w])`, 'g'),
            meant,
        ),
    );
};

// ---- the menu: a size, quick maths, a size of its own ----

const use = (name: string) => {
    menuOpen.value = false;
    write(name);
};

const maths = (change: 'double' | 'half' | 'plus' | 'minus', name = '') =>
    write(quickMaths(props.modelValue || '0', change, name));

const unlink = () => {
    menuOpen.value = false;
    write(
        props.value !== undefined && props.value !== null
            ? written(props.value)
            : '0',
    );
};

const typeIt = () => {
    menuOpen.value = false;
    void edit();
};

const make = async () => {
    const plan = props.plan;
    const number = props.modelValue.trim();

    if (!plan || !isNumber(number)) {
        return;
    }

    menuOpen.value = false;
    const name = plan.makeSize(number, props.hint ?? props.label);
    emit('update:modelValue', name);
    await nextTick();

    const others = plan.sameNumbers(number);

    if (others > 0) {
        toast(`${name} is a size now, with a slider.`, {
            description: `${others} other ${others === 1 ? 'number is' : 'numbers are'} ${number} too.`,
            action: {
                label: `Use ${name} there too`,
                onClick: () => plan.linkNumbers(number, name),
            },
        });
    }
};
</script>

<template>
    <div
        class="formula-field min-w-0"
        :data-kind="pretty ? 'formula' : 'number'"
    >
        <label
            :for="id"
            class="text-muted-foreground mb-0.5 block truncate text-xs select-none md:text-[11px]"
            :class="{ 'cursor-ew-resize': isNumber(modelValue) && !disabled }"
            @pointerdown="startDrag"
            @pointermove="moveDrag"
            @pointerup="endDrag"
            @pointercancel="endDrag"
        >
            {{ label }}
        </label>
        <div
            class="bg-background relative flex h-10 items-center rounded-md border focus-within:ring-2 focus-within:ring-[var(--ring)] md:h-8"
            :class="{ 'border-destructive': problem }"
        >
            <!-- A size, or a formula, shown with its sizes as chips -->
            <button
                v-if="pretty"
                type="button"
                class="flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-hidden px-1.5 text-left text-sm whitespace-nowrap md:text-xs"
                :aria-label="`${label}: ${modelValue}`"
                :disabled="disabled"
                data-test="formula-chips"
                @click="edit"
            >
                <template v-for="(piece, at) in pieces" :key="at">
                    <span
                        v-if="piece.size"
                        class="bg-primary/10 text-primary inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium"
                        :data-size="piece.size.name"
                        >{{ piece.size.name
                        }}<span
                            v-if="pieces.length === 1"
                            class="text-muted-foreground font-normal tabular-nums"
                            >{{ shown(piece.size.value) }}</span
                        ></span
                    >
                    <span
                        v-else
                        class="text-muted-foreground font-mono whitespace-pre"
                        >{{ piece.text }}</span
                    >
                </template>
            </button>
            <input
                v-else
                :id="id"
                ref="input"
                v-model="text"
                type="text"
                autocomplete="off"
                spellcheck="false"
                class="h-full min-w-0 flex-1 bg-transparent px-2 font-mono text-base outline-none md:text-xs"
                :placeholder="placeholder"
                :disabled="disabled"
                :aria-label="label"
                :aria-invalid="problem ? 'true' : undefined"
                @focus="focused = true"
                @input="typed"
                @keydown.enter.prevent="commit"
                @keydown.escape="undo"
                @keydown.tab="tab"
                @keydown.up="key($event, 1)"
                @keydown.down="key($event, -1)"
                @blur="commit"
            />
            <span
                v-if="worked"
                class="text-muted-foreground shrink-0 pr-1 text-xs tabular-nums md:text-[10px]"
                >{{ worked }}</span
            >

            <!-- Up and down a step, as a number's -->
            <span
                v-if="numeric && !pretty"
                class="flex h-full shrink-0 flex-col border-l"
            >
                <button
                    type="button"
                    class="stepper"
                    :aria-label="`${label}: up`"
                    tabindex="-1"
                    :disabled="disabled"
                    data-test="formula-up"
                    @mousedown.prevent
                    @click="nudge(1)"
                >
                    <ChevronUp class="size-3" />
                </button>
                <button
                    type="button"
                    class="stepper border-t"
                    :aria-label="`${label}: down`"
                    tabindex="-1"
                    :disabled="disabled"
                    data-test="formula-down"
                    @mousedown.prevent
                    @click="nudge(-1)"
                >
                    <ChevronDown class="size-3" />
                </button>
            </span>

            <!-- Sizes and quick maths -->
            <span class="inline-flex h-full shrink-0">
                <Popover v-model:open="menuOpen">
                    <PopoverTrigger
                        class="text-muted-foreground hover:text-foreground flex h-full w-8 items-center justify-center border-l md:w-6"
                        :aria-label="`${label}: a size or quick maths`"
                        :disabled="disabled"
                        data-test="formula-menu"
                    >
                        <SquareFunction class="size-3.5" />
                    </PopoverTrigger>
                    <PopoverContent
                        class="w-64 space-y-3 p-3"
                        align="end"
                        data-test="formula-menu-content"
                    >
                        <section class="space-y-1.5">
                            <h4 class="menu-heading">
                                <Variable class="size-3.5" /> Use a size
                            </h4>
                            <p
                                v-if="!sizes.length"
                                class="text-muted-foreground text-xs"
                            >
                                No sizes yet: make this one a size below, or add
                                one under Sizes.
                            </p>
                            <div class="flex flex-wrap gap-1">
                                <button
                                    v-for="size in sizes"
                                    :key="size.name"
                                    type="button"
                                    class="chip"
                                    :class="{
                                        'is-on': modelValue === size.name,
                                    }"
                                    :data-test="`formula-use-${size.name}`"
                                    @click="use(size.name)"
                                >
                                    {{ size.name }}
                                    <span class="text-muted-foreground">{{
                                        shown(size.value)
                                    }}</span>
                                </button>
                            </div>
                        </section>

                        <section
                            v-if="modelValue.trim() !== ''"
                            class="space-y-1.5"
                        >
                            <h4 class="menu-heading">
                                <Sigma class="size-3.5" /> Quick maths
                            </h4>
                            <div class="flex flex-wrap gap-1">
                                <button
                                    type="button"
                                    class="chip"
                                    data-test="formula-double"
                                    @click="maths('double')"
                                >
                                    × 2
                                </button>
                                <button
                                    type="button"
                                    class="chip"
                                    data-test="formula-half"
                                    @click="maths('half')"
                                >
                                    Half
                                </button>
                            </div>
                            <div
                                v-for="change in ['plus', 'minus'] as const"
                                v-show="sizes.length"
                                :key="change"
                                class="flex flex-wrap items-center gap-1"
                            >
                                <span
                                    class="text-muted-foreground w-4 text-sm"
                                    >{{ change === 'plus' ? '+' : '−' }}</span
                                >
                                <button
                                    v-for="size in sizes"
                                    :key="size.name"
                                    type="button"
                                    class="chip"
                                    :data-test="`formula-${change}-${size.name}`"
                                    @click="maths(change, size.name)"
                                >
                                    {{ size.name }}
                                </button>
                            </div>
                            <p
                                class="text-muted-foreground font-mono text-xs"
                                data-test="formula-now"
                            >
                                {{ modelValue }}
                            </p>
                        </section>

                        <div class="flex flex-wrap gap-1.5 border-t pt-2">
                            <button
                                v-if="plan && isNumber(modelValue)"
                                type="button"
                                class="chip"
                                data-test="formula-make-size"
                                @click="make"
                            >
                                Make this a size
                            </button>
                            <button
                                v-if="
                                    !isNumber(modelValue) && modelValue !== ''
                                "
                                type="button"
                                class="chip"
                                data-test="formula-unlink"
                                @click="unlink"
                            >
                                <X class="size-3" /> Just the number
                            </button>
                            <button
                                type="button"
                                class="chip"
                                data-test="formula-type"
                                @click="typeIt"
                            >
                                Type it
                            </button>
                        </div>
                    </PopoverContent>
                </Popover>
            </span>

            <!-- Sizes that start with what is being typed -->
            <ul
                v-if="focused && suggestionsOpen && suggestions.length"
                class="bg-popover absolute top-full left-0 z-30 mt-1 min-w-full rounded-md border p-1 shadow-md"
                role="listbox"
                data-test="formula-suggestions"
            >
                <li v-for="size in suggestions" :key="size.name">
                    <button
                        type="button"
                        class="hover:bg-accent flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left text-sm md:py-1 md:text-xs"
                        role="option"
                        @mousedown.prevent
                        @click="complete(size.name)"
                    >
                        <span class="font-mono">{{ size.name }}</span>
                        <span class="text-muted-foreground tabular-nums">{{
                            shown(size.value)
                        }}</span>
                    </button>
                </li>
            </ul>
        </div>

        <!-- A slip caught as it is typed, put right in a click -->
        <p
            v-if="slip"
            class="mt-0.5 text-xs md:text-[11px]"
            data-test="formula-slip"
        >
            <span class="text-muted-foreground"
                >"{{ slip.unknown }}" is no size: did you mean</span
            >
            <button
                type="button"
                class="text-primary ml-1 font-medium hover:underline"
                data-test="formula-meant"
                @mousedown.prevent
                @click="takeMeant"
            >
                {{ slip.meant }}?
            </button>
        </p>
        <p
            v-else-if="problem"
            class="text-destructive mt-0.5 text-xs md:text-[11px]"
            role="alert"
        >
            {{ problem }}
        </p>
    </div>
</template>

<style scoped>
.stepper {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    color: var(--muted-foreground);
}
.stepper:hover:not(:disabled) {
    color: var(--foreground);
    background-color: var(--accent);
}
@media (min-width: 768px) {
    .stepper {
        width: 1.125rem;
    }
}

.menu-heading {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.75rem;
    font-weight: 600;
}

.chip {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    min-height: 2rem;
    padding: 0 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
}
.chip:hover {
    background-color: var(--accent);
}
.chip.is-on {
    border-color: var(--primary);
    color: var(--primary);
}
@media (min-width: 768px) {
    .chip {
        min-height: 1.625rem;
        font-size: 0.75rem;
    }
}
</style>
