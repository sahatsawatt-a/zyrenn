<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import { inFormula, replaced, suggestFrom } from '@/lib/formulaBox';
import type { BoxOption, Slip } from '@/lib/formulaBox';

// The one formula box every screen shares (tables, workflows, note values,
// exercises): the screen's names as chips to click in, suggestions as it is
// typed (Tab takes the first), each name it doesn't know underlined where it
// is with what it was likely meant to be and a click to put it right, and
// what is wrong in plain words. What it comes to goes under it, in the
// default slot. The text stays free to write; Enter saves when the screen
// says so. Attributes given to it go on the box itself.

defineOptions({ inheritAttrs: false });

const text = defineModel<string>({ required: true });

const props = withDefaults(
    defineProps<{
        // Every name offered as it is typed
        options: BoxOption[];
        // The ones shown as chips above it; none, no chips
        chips?: BoxOption[];
        functions: Record<string, string>;
        // The names it doesn't know, as the screen reckons them
        slips?: Slip[];
        // What is wrong, in plain words
        problem?: string | null;
        // Names written as dotted paths (trigger.order.total)
        dotted?: boolean;
        // A template: names offered only inside {{ }}
        template?: boolean;
        // A screen's own suggestions where it has them (a note's titles and
        // columns); null leaves the box's own
        suggestWith?: (
            text: string,
            cursor: number,
        ) => { from: number; items: BoxOption[] } | null;
        rows?: number;
        placeholder?: string;
        id?: string;
        disabled?: boolean;
        enterSaves?: boolean;
        // Data-test names, for the screen's own browser suites
        boxTest?: string;
        problemTest?: string;
    }>(),
    {
        chips: () => [],
        slips: () => [],
        problem: null,
        rows: 3,
        placeholder: '',
        boxTest: 'formula-box',
        problemTest: 'formula-problem',
    },
);

const emit = defineEmits<{ save: [] }>();

const box = useTemplateRef<HTMLTextAreaElement>('box');
const cursor = ref(0);
const focused = ref(false);

const keepCursor = () => {
    cursor.value = box.value?.selectionStart ?? text.value.length;
};

/** `insert` put in where the cursor is, in place of what is picked out. */
const insertAtCursor = async (insert: string) => {
    const from = box.value?.selectionStart ?? text.value.length;
    const to = box.value?.selectionEnd ?? from;
    text.value = replaced(text.value, from, to, insert);
    await nextTick();
    box.value?.focus();
    box.value?.setSelectionRange(from + insert.length, from + insert.length);
    keepCursor();
};

const suggestions = computed(() => {
    if (!focused.value || props.disabled) {
        return null;
    }

    if (props.template && !inFormula(text.value, cursor.value)) {
        return null;
    }

    const own = props.suggestWith?.(text.value, cursor.value);

    if (own) {
        return own;
    }

    return suggestFrom(
        text.value,
        cursor.value,
        props.options,
        props.functions,
        {
            dotted: props.dotted,
        },
    );
});

const pick = async (item: BoxOption) => {
    if (!suggestions.value) {
        return;
    }

    const from = suggestions.value.from;
    text.value = replaced(text.value, from, cursor.value, item.insert);
    await nextTick();
    box.value?.focus();
    box.value?.setSelectionRange(
        from + item.insert.length,
        from + item.insert.length,
    );
    keepCursor();
};

// Tab takes the first suggestion, and otherwise leaves the box as Tab does
const tab = (event: KeyboardEvent) => {
    const first = suggestions.value?.items[0];

    if (first) {
        event.preventDefault();
        void pick(first);
    }
};

const enter = (event: KeyboardEvent) => {
    if (props.enterSaves) {
        event.preventDefault();
        emit('save');
    }
};

const fix = (at: number) => {
    const slip = props.slips[at];

    if (slip?.insert) {
        text.value = replaced(text.value, slip.from, slip.to, slip.insert);
    }
};

/** The formula in pieces, each slip marked where it is. */
const pieces = computed(() => {
    const out: { words: string; slip: boolean }[] = [];
    let at = 0;

    for (const slip of props.slips) {
        out.push({ words: text.value.slice(at, slip.from), slip: false });
        out.push({ words: text.value.slice(slip.from, slip.to), slip: true });
        at = slip.to;
    }

    out.push({ words: text.value.slice(at), slip: false });

    return out.filter((piece) => piece.words);
});

defineExpose({ insertAtCursor });
</script>

<template>
    <div class="grid min-w-0 gap-2">
        <!-- The screen's names: a click puts one in where the cursor is -->
        <div
            v-if="chips.length && !disabled"
            class="flex flex-wrap gap-1"
            data-test="formula-chips"
        >
            <button
                v-for="chip in chips"
                :key="chip.kind + chip.insert"
                type="button"
                class="hover:bg-accent max-w-full truncate rounded-full px-2 py-0.5 text-xs"
                :class="
                    chip.kind === 'parameter' || chip.kind === 'value'
                        ? 'border border-dashed'
                        : 'bg-muted'
                "
                :data-test="`formula-chip-${chip.id ?? chip.label}`"
                @mousedown.prevent
                @click="insertAtCursor(chip.insert)"
            >
                {{ chip.label }}
            </button>
        </div>

        <div class="relative">
            <textarea
                :id="id"
                ref="box"
                v-model="text"
                v-bind="$attrs"
                :rows="rows"
                spellcheck="false"
                :placeholder="placeholder"
                :disabled="disabled"
                class="border-input bg-background focus-visible:ring-ring/50 w-full rounded-md border px-3 py-2 font-mono text-sm outline-none focus-visible:ring-2"
                :aria-invalid="!!problem || slips.length > 0"
                :data-test="boxTest"
                @input="keepCursor"
                @click="keepCursor"
                @keyup="keepCursor"
                @focus="focused = true"
                @blur="focused = false"
                @keydown.tab="tab"
                @keydown.enter.exact="enter"
            />
            <!-- What goes on from the word typed: Tab takes the first -->
            <ul
                v-if="suggestions?.items.length"
                class="bg-popover absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-md border p-1 shadow-md"
                data-test="formula-suggestions"
            >
                <li
                    v-for="item in suggestions.items"
                    :key="item.kind + item.insert"
                >
                    <button
                        type="button"
                        class="hover:bg-accent flex w-full items-baseline gap-2 rounded px-2 py-1 text-left text-sm"
                        @mousedown.prevent
                        @click="pick(item)"
                    >
                        <span class="font-medium">{{ item.label }}</span>
                        <span
                            class="text-muted-foreground min-w-0 truncate font-mono text-xs"
                            >{{ item.hint }}</span
                        >
                    </button>
                </li>
            </ul>
        </div>

        <!-- A name it doesn't know: shown where it is, and its likely meaning -->
        <div
            v-if="slips.length"
            class="grid gap-1 text-xs"
            data-test="formula-slips"
        >
            <p class="text-muted-foreground font-mono break-all">
                <template v-for="(piece, at) in pieces" :key="at">
                    <span
                        v-if="piece.slip"
                        class="decoration-destructive text-destructive underline decoration-wavy underline-offset-4"
                        >{{ piece.words }}</span
                    ><template v-else>{{ piece.words }}</template>
                </template>
            </p>
            <p
                v-for="(slip, at) in slips"
                :key="slip.from"
                class="text-destructive"
            >
                Nothing here is called “{{ slip.word }}”<template
                    v-if="slip.meant"
                    >: did you mean
                    <button
                        type="button"
                        class="font-semibold underline underline-offset-2"
                        :data-test="`formula-fix-${at}`"
                        @click="fix(at)"
                    >
                        {{ slip.meant }}</button
                    >?</template
                >
            </p>
        </div>
        <p
            v-if="problem"
            class="text-destructive text-xs"
            :data-test="problemTest"
        >
            {{ problem }}
        </p>

        <slot />
    </div>
</template>
