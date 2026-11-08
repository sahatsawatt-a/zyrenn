<script setup lang="ts">
import { ImageIcon, SquareDashed, Table2 } from '@lucide/vue';
import { computed, nextTick, ref } from 'vue';
import MediaPickerDialog from '@/components/media/MediaPickerDialog.vue';
import type { PickedMedia } from '@/components/media/MediaPickerDialog.vue';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { replaced } from '@/lib/formulaBox';
import { exerciseSlips, madeBlank } from '../lib/formulaBox';

// Help over a question's words, as they are written: each value that changes
// as a chip putting {{a}} in where the cursor is, a {{= }} to work one out,
// and -- for fill in the blanks -- the words picked out made a blank. A name
// inside {{ }} that isn't one of its values is pointed out, with a click to
// put it right. A picture (uploaded, from the Drive or a link) and a table
// go in as Markdown, drawn beneath as doing it will show them. The words stay
// free to write; nothing here is needed.

const text = defineModel<string>({ required: true });

const props = withDefaults(
    defineProps<{
        // The words' own box, for where the cursor is
        box: HTMLTextAreaElement | null;
        names: string[];
        blanks?: boolean;
        // A picture and a table can go in
        media?: boolean;
        // Its test names begin so: two boxes of one question, two names
        tests?: string;
    }>(),
    { blanks: false, media: false, tests: 'question-words' },
);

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

/** Put in as a block of its own: a blank line before and after. */
const putInBlock = (insert: string) => {
    const from = props.box?.selectionStart ?? text.value.length;
    const before = text.value.slice(0, from);
    const lead =
        before === '' || before.endsWith('\n\n')
            ? ''
            : before.endsWith('\n')
              ? '\n'
              : '\n\n';

    return putIn(`${lead}${insert}\n\n`);
};

const picking = ref(false);

const addPictures = (picked: PickedMedia[]) =>
    putInBlock(
        picked
            .map(
                ({ src, name }) =>
                    `![${name.replace(/[[\]()]/g, '').trim() || 'picture'}](${src})`,
            )
            .join('\n\n'),
    );

// Columns across, with a heading row and two rows to fill in
const TABLES = [2, 3, 4];

const addTable = (columns: number) => {
    const cells = (words: (at: number) => string) =>
        `| ${Array.from({ length: columns }, (_, at) => words(at)).join(' | ')} |`;

    return putInBlock(
        [
            cells((at) => `Heading ${at + 1}`),
            cells(() => '---'),
            cells(() => ' '),
            cells(() => ' '),
        ].join('\n'),
    );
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
        v-if="names.length || blanks || media"
        class="flex flex-wrap items-center gap-1"
        :data-test="`${tests}-help`"
    >
        <button
            v-for="name in names"
            :key="name"
            type="button"
            class="hover:bg-accent rounded-full border border-dashed px-2 py-0.5 font-mono text-xs"
            :data-test="`${tests}-value-${name}`"
            @mousedown.prevent
            @click="putIn(`{{${name}}}`)"
            v-text="`{{${name}}}`"
        />
        <button
            v-if="names.length"
            type="button"
            class="bg-muted hover:bg-accent rounded-full px-2 py-0.5 font-mono text-xs"
            title="Worked out from the values, such as {{= V / R}}"
            :data-test="`${tests}-formula`"
            @mousedown.prevent
            @click="putIn('{{= }}', 2)"
            v-text="'{{= …}}'"
        />
        <button
            v-if="blanks"
            type="button"
            class="hover:bg-accent inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
            :data-test="`${tests}-blank`"
            @mousedown.prevent
            @click="blank"
        >
            <SquareDashed class="size-3" /> Make blank
        </button>
        <template v-if="media">
            <button
                type="button"
                class="hover:bg-accent text-muted-foreground inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
                :data-test="`${tests}-picture`"
                @mousedown.prevent
                @click="picking = true"
            >
                <ImageIcon class="size-3" /> Picture
            </button>
            <DropdownMenu>
                <DropdownMenuTrigger as-child>
                    <button
                        type="button"
                        class="hover:bg-accent text-muted-foreground inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
                        :data-test="`${tests}-table`"
                        @mousedown.prevent
                    >
                        <Table2 class="size-3" /> Table
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                    <DropdownMenuItem
                        v-for="columns in TABLES"
                        :key="columns"
                        :data-test="`${tests}-table-${columns}`"
                        @select="addTable(columns)"
                        >{{ columns }} columns</DropdownMenuItem
                    >
                </DropdownMenuContent>
            </DropdownMenu>
            <MediaPickerDialog
                v-model:open="picking"
                kind="image"
                destination="the question"
                @insert="addPictures"
            />
        </template>
    </div>
    <div
        v-if="slips.length"
        class="grid gap-0.5 text-xs"
        :data-test="`${tests}-slips`"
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
                    :data-test="`${tests}-fix-${at}`"
                    @click="fix(at)"
                >
                    {{ slip.meant }}</button
                >?</template
            >
        </p>
    </div>
</template>
