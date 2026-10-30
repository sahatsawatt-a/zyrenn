<script setup lang="ts">
import { ExternalLink, Package, Plus, X } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import Tip from '@/components/common/Tip.vue';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import ColourPicker from '@/features/boards/inspector/ColourPicker.vue';
import { MODEL_COLOR } from '@/lib/models';
import type { DesignPlan } from '../composables/useDesign';
import { NAME, SETTINGS, SHAPE_ARGS, SHAPE_OPTIONS } from '../lang/parse';
import type { Axis, PartLine } from '../lang/parse';
import { show } from '@/routes/designs';
import PartRatings from '@/features/circuits/PartRatings.vue';
import FormulaField from './FormulaField.vue';
import type { SizeChoice } from './FormulaField.vue';

// The part chosen, as fields: its sizes, where it is, its turn, its copies
// and the rest, each a number or a formula of the design's sizes. Every
// change is written into its line of the text (useDesign.edit), so the text
// stays what the design is. What is seldom wanted -- sides, mirror, a third
// repeat, its own colour -- waits behind More.
const props = defineProps<{ plan: DesignPlan; name: string }>();

const part = computed(
    () =>
        props.plan.read.value.parts.find((each) => each.name === props.name) ??
        null,
);
const worked = computed(
    () =>
        props.plan.worked.value.parts.find(
            (each) => each.name === props.name,
        ) ?? null,
);
/** The design's sizes, each with what it comes to now, for the fields' lists. */
const sizes = computed<SizeChoice[]>(() => {
    const now = new Map(
        props.plan.worked.value.sizes.map((size) => [size.name, size.value]),
    );

    return props.plan.read.value.sizes.map((size) => ({
        name: size.name,
        value: now.get(size.name) ?? null,
    }));
});
const units = computed(() => props.plan.read.value.settings.units);
/** A step of a size or a place: a millimetre, half a centimetre, five centimetres. */
const step = computed(() => ({ mm: 1, cm: 0.5, m: 0.05 })[units.value]);

const AXES: Axis[] = ['x', 'y', 'z'];

/** The part's line changed by `change`. */
const set = (change: (part: PartLine) => void) =>
    props.plan.edit(props.name, (line) => {
        change(line);

        return line;
    });

// ---- what each number comes to now, shown beside a formula ----

const shapeValue = (key: string): number | null => {
    const shape = worked.value?.shape as Record<string, unknown> | undefined;
    const value = shape?.[key];

    return typeof value === 'number' ? value : null;
};

/** The worked-out keys of a shape's sizes, in the order its line has them. */
const ARG_KEYS: Record<string, string[]> = {
    box: ['width', 'depth', 'height'],
    cylinder: ['diameter', 'height'],
    cone: ['bottom', 'top', 'height'],
    sphere: ['diameter'],
    coil: ['diameter', 'height', 'turns'],
};

const argLabel = (label: string) =>
    label.charAt(0).toUpperCase() + label.slice(1);

const setArg = (at: number, value: string) =>
    set((line) => {
        const wanted = SHAPE_ARGS[line.shape].length;
        line.args = Array.from(
            { length: wanted },
            (_, i) => line.args[i] ?? '0',
        );
        line.args[at] = value || '0';
    });

/** A shape's options in the panel: the common ones; the rest under More. */
const OPTIONS: Record<string, { label: string; more?: boolean }> = {
    round: { label: 'Rounding' },
    hole: { label: 'Hole through it (diameter)' },
    height: { label: 'Height' },
    size: { label: 'Letter size' },
    depth: { label: 'Depth' },
    thick: { label: 'Thickness (diameter)' },
    top: { label: 'Top diameter (narrowing)', more: true },
    sides: { label: 'Sides (0 for smooth)', more: true },
};
const optionsOf = (more: boolean) =>
    (part.value ? SHAPE_OPTIONS[part.value.shape] : []).filter(
        (word) => !!OPTIONS[word].more === more,
    );

const setOption = (word: string, value: string) =>
    set((line) => {
        if (value === '') {
            delete line.options[word];
        } else {
            line.options[word] = value;
        }
    });

// ---- where it is, and its turn ----

const setTriple = (which: 'at' | 'turn', axis: number, value: string) =>
    set((line) => {
        const three = [...(line[which] ?? ['0', '0', '0'])] as [
            string,
            string,
            string,
        ];
        three[axis] = value || '0';
        // All nought says nothing: the line leaves it out
        line[which] = three.every((each) => each === '0') ? null : three;
    });

// ---- its copies ----

const setRepeat = (
    at: number,
    key: 'count' | 'every' | 'along',
    value: string,
) =>
    set((line) => {
        const row = line.repeat[at];

        if (row) {
            (row as Record<string, string>)[key] = value || '1';
        }
    });

const addRepeat = () =>
    set((line) => {
        const used = new Set(line.repeat.map((row) => row.along));
        const along = AXES.find((axis) => !used.has(axis)) ?? 'x';
        line.repeat.push({ count: '2', every: '10', along });
    });

const removeRepeat = (at: number) =>
    set((line) => {
        line.repeat.splice(at, 1);
    });

const toggleMirror = (axis: Axis) =>
    set((line) => {
        line.mirror = line.mirror.includes(axis)
            ? line.mirror.filter((each) => each !== axis)
            : AXES.filter(
                  (each) => each === axis || line.mirror.includes(each),
              );
    });

// ---- a prism's corners, a tube's points, a text's words ----

// A tube's points are x, y, z and two make one; a prism's and a revolve's
// are two numbers each, and three make one
const pointed = computed(() =>
    ['prism', 'revolve', 'tube'].includes(part.value?.shape ?? ''),
);
const inTube = computed(() => part.value?.shape === 'tube');
const fewestPoints = computed(() => (inTube.value ? 2 : 3));

const setCorner = (at: number, xy: number, value: string) =>
    set((line) => {
        line.points[at][xy] = value || '0';
    });

// One more past the last: a tube's on the way it was going, as far again;
// otherwise, or where they are formulas, 5 further up its last number
const addCorner = () =>
    set((line) => {
        const last = [...(line.points.at(-1) ?? ['0', '0', '0'])];
        const before = line.points.at(-2);
        const numbers = [...last, ...(before ?? [])].every((each) =>
            Number.isFinite(Number(each)),
        );

        if (inTube.value && before && numbers) {
            line.points.push(
                last.map((each, i) =>
                    String(
                        Math.round(
                            (2 * Number(each) - Number(before[i])) * 1000,
                        ) / 1000,
                    ),
                ),
            );

            return;
        }

        const further = last.length - 1;
        const was = last[further];
        last[further] = Number.isFinite(Number(was))
            ? String(Number(was) + 5)
            : `${was} + 5`;
        line.points.push(last);
    });

const removeCorner = (at: number) =>
    set((line) => {
        if (line.points.length > fewestPoints.value) {
            line.points.splice(at, 1);
        }
    });

const words = ref('');
watch(
    () => part.value?.text,
    (now) => (words.value = now ?? ''),
    { immediate: true },
);
const setWords = () => {
    const now = words.value.replace(/"/g, '').trim();

    if (now && now !== part.value?.text) {
        set((line) => (line.text = now));
    } else {
        words.value = part.value?.text ?? '';
    }
};

// ---- its name ----

const name = ref(props.name);
const nameProblem = ref('');
watch(
    () => props.name,
    (now) => {
        name.value = now;
        nameProblem.value = '';
    },
);

const rename = () => {
    const now = name.value.trim();

    if (now === props.name) {
        nameProblem.value = '';

        return;
    }

    nameProblem.value = !NAME.test(now)
        ? 'Letters, digits, - and _, starting with a letter'
        : (SETTINGS as readonly string[]).includes(now) ||
            props.plan.read.value.parts.some((each) => each.name === now)
          ? `"${now}" is taken`
          : '';

    if (!nameProblem.value) {
        props.plan.rename(props.name, now);
    }
};

const moreOpen = ref(false);
</script>

<template>
    <div v-if="part" class="space-y-4 md:space-y-3" data-test="part-panel">
        <!-- Its name, and whether it is added or cut -->
        <div class="flex items-end gap-2">
            <label class="min-w-0 flex-1">
                <span
                    class="text-muted-foreground mb-0.5 block text-xs md:text-[11px]"
                    >Name</span
                >
                <input
                    v-model="name"
                    class="bg-background h-10 w-full rounded-md border px-2 text-base font-medium outline-none focus:ring-2 focus:ring-[var(--ring)] md:h-8 md:text-sm"
                    :class="{ 'border-destructive': nameProblem }"
                    aria-label="Part name"
                    spellcheck="false"
                    data-test="part-name"
                    @keydown.enter.prevent="rename"
                    @blur="rename"
                />
            </label>
            <Tip
                :text="
                    part.hole
                        ? 'A hole: cut from the parts above it'
                        : 'Solid: added to the parts above it'
                "
            >
                <label
                    class="flex h-10 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-sm md:h-8 md:text-xs"
                >
                    <Switch
                        :model-value="part.hole"
                        data-test="part-hole"
                        @update:model-value="plan.toggleHole(part.name)"
                    />
                    Hole
                </label>
            </Tip>
        </div>
        <p
            v-if="nameProblem"
            class="text-destructive -mt-2 text-xs md:text-[11px]"
            role="alert"
        >
            {{ nameProblem }}
        </p>

        <!-- Another design, used whole: which, and a way to it -->
        <section
            v-if="part.shape === 'component'"
            class="space-y-1.5"
            data-test="part-component"
        >
            <h3 class="panel-heading">Design</h3>
            <a
                v-if="part.ref"
                :href="show.url(part.ref)"
                target="_blank"
                class="hover:bg-accent flex h-10 items-center gap-2 rounded-md border px-2.5 text-sm md:h-8"
            >
                <Package class="text-muted-foreground size-4 shrink-0" />
                <span class="min-w-0 flex-1 truncate">{{
                    plan.componentTitle(part.ref) ?? part.ref
                }}</span>
                <ExternalLink class="text-muted-foreground size-3.5" />
            </a>
            <p class="text-muted-foreground text-xs md:text-[11px]">
                Used as it is saved: to change it, change that design.
            </p>
            <!-- One of the system's parts: what it is rated for -->
            <PartRatings v-if="part.ref" :symbol="part.ref" />
        </section>

        <!-- Its size -->
        <section v-else class="space-y-1.5">
            <h3 class="panel-heading">
                {{ part.shape === 'text' ? 'Text' : 'Size' }}
                <span class="text-muted-foreground font-normal"
                    >· {{ part.shape }}, in {{ units }}</span
                >
            </h3>

            <label v-if="part.shape === 'text'" class="block">
                <span
                    class="text-muted-foreground mb-0.5 block text-xs md:text-[11px]"
                    >Words</span
                >
                <input
                    v-model="words"
                    class="bg-background h-10 w-full rounded-md border px-2 text-base outline-none focus:ring-2 focus:ring-[var(--ring)] md:h-8 md:text-sm"
                    aria-label="Words"
                    data-test="part-words"
                    @keydown.enter.prevent="setWords"
                    @blur="setWords"
                />
            </label>

            <div
                v-if="SHAPE_ARGS[part.shape].length"
                class="grid grid-cols-3 gap-2"
            >
                <FormulaField
                    :plan="plan"
                    :step="step"
                    v-for="(label, at) in SHAPE_ARGS[part.shape]"
                    :key="label"
                    :model-value="part.args[at] ?? ''"
                    :label="argLabel(label)"
                    :hint="`${part.name}_${label.split(' ')[0]}`"
                    :sizes="sizes"
                    :value="shapeValue(ARG_KEYS[part.shape]?.[at] ?? '')"
                    :data-test="`part-arg-${at}`"
                    @update:model-value="setArg(at, $event)"
                />
            </div>

            <!-- A prism's corners, x, y each; a revolve's outline, out, up; a tube's points, x, y, z -->
            <div v-if="pointed" class="space-y-1.5">
                <div
                    v-for="(point, at) in part.points"
                    :key="at"
                    class="flex items-end gap-2"
                >
                    <FormulaField
                        :plan="plan"
                        :step="step"
                        class="flex-1"
                        :model-value="point[0]"
                        :label="`${inTube ? 'Point' : 'Corner'} ${at + 1} x`"
                        :sizes="sizes"
                        @update:model-value="setCorner(at, 0, $event)"
                    />
                    <FormulaField
                        v-for="axis in inTube ? [1, 2] : [1]"
                        :key="axis"
                        :plan="plan"
                        :step="step"
                        class="flex-1"
                        :model-value="point[axis] ?? '0'"
                        :label="axis === 1 ? 'y' : 'z'"
                        :sizes="sizes"
                        @update:model-value="setCorner(at, axis, $event)"
                    />
                    <button
                        type="button"
                        class="panel-icon"
                        :disabled="part.points.length <= fewestPoints"
                        :aria-label="`Take ${inTube ? 'point' : 'corner'} ${at + 1} away`"
                        @click="removeCorner(at)"
                    >
                        <X class="size-3.5" />
                    </button>
                </div>
                <button type="button" class="panel-add" @click="addCorner">
                    <Plus class="size-3.5" />
                    {{ inTube ? 'A point' : 'A corner' }}
                </button>
            </div>

            <div v-if="optionsOf(false).length" class="grid grid-cols-2 gap-2">
                <FormulaField
                    :plan="plan"
                    :step="step"
                    v-for="word in optionsOf(false)"
                    :key="word"
                    :model-value="part.options[word] ?? ''"
                    :label="OPTIONS[word].label"
                    :hint="`${part.name}_${word}`"
                    :sizes="sizes"
                    :value="shapeValue(word)"
                    :optional="
                        !(word === 'height' && part.shape === 'prism') &&
                        word !== 'thick'
                    "
                    placeholder="0"
                    :data-test="`part-option-${word}`"
                    @update:model-value="setOption(word, $event)"
                />
            </div>
        </section>

        <!-- Where it is: the middle of its base -->
        <section class="space-y-1.5">
            <h3 class="panel-heading">
                At
                <span class="text-muted-foreground font-normal"
                    >· the middle of its base</span
                >
            </h3>
            <div class="grid grid-cols-3 gap-2">
                <FormulaField
                    :plan="plan"
                    :step="step"
                    v-for="(axis, at) in AXES"
                    :key="axis"
                    :model-value="part.at?.[at] ?? '0'"
                    :label="axis"
                    :hint="`${part.name}_${axis}`"
                    :sizes="sizes"
                    :value="worked?.at[at]"
                    :data-test="`part-at-${axis}`"
                    @update:model-value="setTriple('at', at, $event)"
                />
            </div>
        </section>

        <section class="space-y-1.5">
            <h3 class="panel-heading">
                Turn
                <span class="text-muted-foreground font-normal"
                    >· degrees about each</span
                >
            </h3>
            <div class="grid grid-cols-3 gap-2">
                <FormulaField
                    v-for="(axis, at) in AXES"
                    :key="axis"
                    :plan="plan"
                    :model-value="part.turn?.[at] ?? '0'"
                    :step="15"
                    :label="axis"
                    :hint="`${part.name}_turn_${axis}`"
                    :sizes="sizes"
                    :value="worked?.turn[at]"
                    :data-test="`part-turn-${axis}`"
                    @update:model-value="setTriple('turn', at, $event)"
                />
            </div>
        </section>

        <!-- Copies in a row: two here, a third under More -->
        <section class="space-y-1.5">
            <h3 class="panel-heading">Repeat</h3>
            <template v-for="(row, at) in part.repeat" :key="at">
                <div
                    v-if="at < 2 || moreOpen"
                    class="flex items-end gap-2"
                    :data-test="`part-repeat-${at}`"
                >
                    <FormulaField
                        :plan="plan"
                        class="w-24 shrink-0"
                        :model-value="row.count"
                        label="Copies"
                        :step="1"
                        :sizes="sizes"
                        @update:model-value="setRepeat(at, 'count', $event)"
                    />
                    <FormulaField
                        :plan="plan"
                        :step="step"
                        class="min-w-0 flex-1"
                        :model-value="row.every"
                        label="Every"
                        :hint="`${part.name}_spacing`"
                        :sizes="sizes"
                        @update:model-value="setRepeat(at, 'every', $event)"
                    />
                    <div
                        class="flex h-10 shrink-0 rounded-md border p-0.5 md:h-8"
                        role="radiogroup"
                        aria-label="Along"
                    >
                        <button
                            v-for="axis in AXES"
                            :key="axis"
                            type="button"
                            role="radio"
                            class="w-8 rounded text-sm md:w-6 md:text-xs"
                            :class="
                                row.along === axis
                                    ? 'bg-primary text-primary-foreground'
                                    : 'hover:bg-accent'
                            "
                            :aria-checked="row.along === axis"
                            @click="setRepeat(at, 'along', axis)"
                        >
                            {{ axis }}
                        </button>
                    </div>
                    <button
                        type="button"
                        class="panel-icon"
                        aria-label="No more copies this way"
                        @click="removeRepeat(at)"
                    >
                        <X class="size-3.5" />
                    </button>
                </div>
            </template>
            <button
                v-if="part.repeat.length < 2"
                type="button"
                class="panel-add"
                data-test="part-add-repeat"
                @click="addRepeat"
            >
                <Plus class="size-3.5" /> Copies in a row
            </button>
        </section>

        <!-- What is seldom wanted -->
        <FoldSection v-model:open="moreOpen" title="More" data-test="part-more">
            <div class="space-y-3 pt-1">
                <label class="flex items-start gap-2">
                    <Switch
                        :model-value="part.ghost"
                        aria-label="Ghost"
                        data-test="part-ghost"
                        @update:model-value="
                            set((line) => (line.ghost = $event))
                        "
                    />
                    <span class="text-sm md:text-xs">
                        Ghost
                        <span
                            class="text-muted-foreground block text-xs md:text-[11px]"
                            >Seen through, and not printed: what goes inside, to
                            see it fits.</span
                        >
                    </span>
                </label>

                <label class="flex items-start gap-2">
                    <Switch
                        :model-value="part.wrap"
                        aria-label="Wrap round the middle"
                        data-test="part-wrap"
                        @update:model-value="
                            set((line) => (line.wrap = $event))
                        "
                    />
                    <span class="text-sm md:text-xs">
                        Wrap round the middle
                        <span
                            class="text-muted-foreground block text-xs md:text-[11px]"
                            >Bent round the design's upright middle line, at its
                            own distance: a mark on a cylinder's round
                            side.</span
                        >
                    </span>
                </label>

                <div
                    v-if="optionsOf(true).length"
                    class="grid grid-cols-2 gap-2"
                >
                    <FormulaField
                        :plan="plan"
                        :step="step"
                        v-for="word in optionsOf(true)"
                        :key="word"
                        :model-value="part.options[word] ?? ''"
                        :label="OPTIONS[word].label"
                        :hint="`${part.name}_${word}`"
                        :sizes="sizes"
                        optional
                        placeholder="0"
                        :data-test="`part-option-${word}`"
                        @update:model-value="setOption(word, $event)"
                    />
                </div>

                <div class="space-y-1">
                    <h3 class="panel-heading">Mirror</h3>
                    <p class="text-muted-foreground text-xs md:text-[11px]">
                        A copy on the far side of each line through the middle.
                    </p>
                    <div class="flex gap-1.5">
                        <button
                            v-for="axis in AXES"
                            :key="axis"
                            type="button"
                            class="h-9 rounded-md border px-3.5 text-sm md:h-7 md:px-2.5 md:text-xs"
                            :class="
                                part.mirror.includes(axis)
                                    ? 'bg-primary text-primary-foreground border-transparent'
                                    : 'hover:bg-accent'
                            "
                            :aria-pressed="part.mirror.includes(axis)"
                            :data-test="`part-mirror-${axis}`"
                            @click="toggleMirror(axis)"
                        >
                            {{ axis }}
                        </button>
                    </div>
                </div>

                <button
                    v-if="part.repeat.length === 2"
                    type="button"
                    class="panel-add"
                    @click="addRepeat"
                >
                    <Plus class="size-3.5" /> A third row of copies
                </button>

                <div class="flex items-center gap-2">
                    <h3 class="panel-heading">Its own colour</h3>
                    <span class="inline-flex">
                        <Popover>
                            <PopoverTrigger as-child>
                                <button
                                    type="button"
                                    class="flex size-7 items-center justify-center rounded-md border"
                                    aria-label="Its own colour"
                                    data-test="part-colour"
                                >
                                    <span
                                        class="size-4 rounded-full border"
                                        :style="{
                                            background:
                                                part.color ||
                                                plan.read.value.settings
                                                    .color ||
                                                MODEL_COLOR,
                                        }"
                                    />
                                </button>
                            </PopoverTrigger>
                            <PopoverContent class="w-64 p-3" align="start">
                                <ColourPicker
                                    :model-value="part.color || MODEL_COLOR"
                                    label="Its own colour"
                                    @update:model-value="
                                        set(
                                            (line) =>
                                                (line.color =
                                                    $event === 'transparent'
                                                        ? null
                                                        : $event),
                                        )
                                    "
                                />
                            </PopoverContent>
                        </Popover>
                    </span>
                    <button
                        v-if="part.color"
                        type="button"
                        class="text-muted-foreground text-xs hover:underline"
                        @click="set((line) => (line.color = null))"
                    >
                        The design's
                    </button>
                </div>
            </div>
        </FoldSection>
    </div>
</template>

<style scoped>
.panel-heading {
    font-size: 0.875rem;
    font-weight: 600;
}

.panel-icon {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: var(--radius-md);
    color: var(--muted-foreground);
}
.panel-icon:hover:not(:disabled) {
    color: var(--foreground);
    background-color: var(--accent);
}
.panel-icon:disabled {
    opacity: 0.4;
}

.panel-add {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    min-height: 2.25rem;
    font-size: 0.875rem;
    color: var(--muted-foreground);
}
.panel-add:hover {
    color: var(--foreground);
}

/* On a desk, as dense as the rest of the page */
@media (min-width: 768px) {
    .panel-heading,
    .panel-add {
        font-size: 0.75rem;
    }
    .panel-add {
        min-height: 0;
    }
    .panel-icon {
        width: 2rem;
        height: 2rem;
    }
}
</style>
