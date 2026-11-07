<script setup lang="ts">
import { SquareDashed } from '@lucide/vue';
import { computed, nextTick } from 'vue';
import { replaced } from '@/lib/formulaBox';
import { exerciseSlips, madeBlank } from '../lib/formulaBox';

// Help over a question's words, as they are written: each value that changes
// as a chip putting {{a}} in where the cursor is, a {{= }} to work one out,
// and -- for fill in the blanks -- the words picked out made a blank. A name
// inside {{ }} that isn't one of its values is pointed out, with a click to
// put it right. The words stay free to write; nothing here is needed.

const text = defineModel<string>({ required: true });

const props = defineProps<{
    // The words' own box, for where the cursor is
    box: HTMLTextAreaElement | null;
    names: string[];
    blanks: boolean;
}>();

const slips = computed(() =>
    props.names.length ? exerciseSlips(text.value, props.names, true) : [],
);

const putIn = async (insert: string, back = 0) => {
    const from = props.box?.selectionStart ?? text.value.length;
    const to = props.box?.selectionEnd ?? from;
    text.value = replaced(text.value, from, to, insert);
    await nextTick();
    const at = from + insert.length - back;
    props.box?.focus();
    props.box?.setSelectionRange(at, at);
};

const blank = async () => {
    const from = props.box?.selectionStart ?? text.value.length;
    const to = props.box?.selectionEnd ?? from;
    const made = madeBlank(text.value, from, to);
    text.value = made.text;
    await nextTick();
    props.box?.focus();
    props.box?.setSelectionRange(made.cursor, made.cursor);
};

const fix = (at: number) => {
    const slip = slips.value[at];

    if (slip?.insert) {
        text.value = replaced(text.value, slip.from, slip.to, slip.insert);
    }
};
</script>

<template>
    <div
        v-if="names.length || blanks"
        class="flex flex-wrap items-center gap-1"
        data-test="question-words-help"
    >
        <button
            v-for="name in names"
            :key="name"
            type="button"
            class="hover:bg-accent rounded-full border border-dashed px-2 py-0.5 font-mono text-xs"
            :data-test="`question-words-value-${name}`"
            @mousedown.prevent
            @click="putIn(`{{${name}}}`)"
            v-text="`{{${name}}}`"
        />
        <button
            v-if="names.length"
            type="button"
            class="bg-muted hover:bg-accent rounded-full px-2 py-0.5 font-mono text-xs"
            title="Worked out from the values, such as {{= V / R}}"
            data-test="question-words-formula"
            @mousedown.prevent
            @click="putIn('{{= }}', 2)"
            v-text="'{{= …}}'"
        />
        <button
            v-if="blanks"
            type="button"
            class="hover:bg-accent inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
            data-test="question-words-blank"
            @mousedown.prevent
            @click="blank"
        >
            <SquareDashed class="size-3" /> Make blank
        </button>
    </div>
    <div
        v-if="slips.length"
        class="grid gap-0.5 text-xs"
        data-test="question-words-slips"
    >
        <p
            v-for="(slip, at) in slips"
            :key="slip.from"
            class="text-destructive"
        >
            No value is called “{{ slip.word }}”<template v-if="slip.meant"
                >: did you mean
                <button
                    type="button"
                    class="font-semibold underline underline-offset-2"
                    :data-test="`question-words-fix-${at}`"
                    @click="fix(at)"
                >
                    {{ slip.meant }}</button
                >?</template
            >
        </p>
    </div>
</template>
