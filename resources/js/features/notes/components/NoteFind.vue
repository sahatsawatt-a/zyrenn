<script setup lang="ts">
import {
    CaseSensitive,
    ChevronDown,
    ChevronRight,
    ChevronUp,
    Replace,
    ReplaceAll,
    WholeWord,
    X,
} from '@lucide/vue';
import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Transaction } from '@tiptap/pm/state';
import { yUndoPluginKey } from '@tiptap/y-tiptap';
import {
    computed,
    onBeforeUnmount,
    ref,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import { toast } from 'vue-sonner';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    MOST_FOUND,
    nearest,
    replaceAll,
    stepTo,
} from '@/features/notes/lib/findText';
import type { Finding } from '@/features/notes/nodes/FindMarks';
import { findKey, findingIn } from '@/features/notes/nodes/FindMarks';

/**
 * The note's find bar: the matches lit in the text (FindMarks), stepped
 * through with Enter and Shift+Enter. Replacing, and matching case or whole
 * words, wait folded until wanted; a reader can find but not replace.
 */
const props = defineProps<{ editor: Editor; editable: boolean }>();
const open = defineModel<boolean>('open', { required: true });

const words = ref('');
const withWords = ref('');
const matchCase = ref(false);
const wholeWord = ref(false);
const replacing = ref(false);
const finding = shallowRef<Finding>(findingIn(props.editor.state));
const input = useTemplateRef<HTMLInputElement>('input');

const follow = () => (finding.value = findingIn(props.editor.state));
props.editor.on('transaction', follow);

const ask = (asked: Partial<Finding>) =>
    props.editor.view.dispatch(props.editor.state.tr.setMeta(findKey, asked));

/** A shared note's undo, which runs edits close together into one step. */
const sharedUndo = () =>
    yUndoPluginKey.getState(props.editor.state)?.undoManager as
        | { stopCapturing: () => void }
        | undefined;

/**
 * A replace made as a step of its own to undo, apart from typing or another
 * replace just before or after it -- in a shared note and in one's own.
 */
const change = (tr: Transaction) => {
    sharedUndo()?.stopCapturing();
    props.editor.view.dispatch(closeHistory(tr));
    sharedUndo()?.stopCapturing();
};

/** The match shown, scrolled to the middle of the screen. */
const reveal = () =>
    props.editor.view.dom
        .querySelector('.find-current')
        ?.scrollIntoView({ block: 'center' });

// What is looked for changed: start from the match at or after the caret
watch([words, matchCase, wholeWord], () => {
    ask({
        words: words.value,
        options: { matchCase: matchCase.value, wholeWord: wholeWord.value },
    });
    ask({
        current: nearest(
            findingIn(props.editor.state).found,
            props.editor.state.selection.from,
        ),
    });
    reveal();
});

const total = computed(() => finding.value.found.length);
const count = computed(() => {
    if (!words.value) return '';
    if (total.value === 0) return 'No match';

    const of = total.value >= MOST_FOUND ? `${MOST_FOUND}+` : total.value;

    return `${finding.value.current + 1} of ${of}`;
});

const go = (by: 1 | -1) => {
    if (total.value === 0) return;

    ask({ current: stepTo(finding.value.current, by, total.value) });
    reveal();
};

/**
 * The match shown replaced, and on to the one after it -- after what was put
 * in, so words that hold what is looked for aren't found again -- round to
 * the first after the last.
 */
const replaceOne = () => {
    const match = finding.value.found[finding.value.current];

    if (!match || !props.editable) return;

    change(
        props.editor.state.tr.insertText(withWords.value, match.from, match.to),
    );
    ask({
        current: nearest(
            findingIn(props.editor.state).found,
            match.from + withWords.value.length,
        ),
    });
    reveal();

    if (total.value === 0) {
        input.value?.focus();
    }
};

/** Every match replaced in one change, taken back by one undo. */
const replaceEvery = () => {
    const found = finding.value.found;

    if (found.length === 0 || !props.editable) return;

    change(replaceAll(props.editor.state.tr, found, withWords.value));
    // Its button is then off, which would leave Esc with nothing to hear it
    input.value?.focus();
    toast(
        found.length === 1
            ? 'Replaced 1 match'
            : `Replaced ${found.length} matches`,
    );
};

const close = () => {
    open.value = false;
};

onBeforeUnmount(() => {
    props.editor.off('transaction', follow);

    if (!props.editor.isDestroyed) {
        ask({ words: '' });
    }
});

defineExpose({
    /** Opened again, or Ctrl+F once more: the words picked out are looked for. */
    begin: (picked: string) => {
        if (picked) {
            words.value = picked;
        }

        input.value?.focus();
        input.value?.select();
    },
});
</script>

<template>
    <div
        class="bg-popover text-popover-foreground flex w-[min(24rem,100%)] flex-col gap-1 rounded-lg border p-1 shadow-md"
        role="search"
        aria-label="Find in this note"
        data-test="note-find"
        @keydown.esc.prevent="close"
    >
        <div class="flex items-center gap-0.5">
            <Tip v-if="editable" :text="replacing ? 'Hide replace' : 'Replace'">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :aria-expanded="replacing"
                    aria-label="Replace"
                    data-test="note-find-replacing"
                    @click="replacing = !replacing"
                >
                    <ChevronDown v-if="replacing" />
                    <ChevronRight v-else />
                </Button>
            </Tip>
            <input
                ref="input"
                v-model="words"
                type="text"
                placeholder="Find"
                aria-label="Find"
                class="placeholder:text-muted-foreground h-8 min-w-0 flex-1 bg-transparent px-2 text-sm outline-none"
                data-test="note-find-words"
                @keydown.enter.exact.prevent="go(1)"
                @keydown.shift.enter.prevent="go(-1)"
            />
            <span
                class="text-muted-foreground shrink-0 px-1 text-xs tabular-nums"
                aria-live="polite"
                data-test="note-find-count"
                >{{ count }}</span
            >
            <Tip text="Match case">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :class="{ 'bg-accent text-accent-foreground': matchCase }"
                    :aria-pressed="matchCase"
                    aria-label="Match case"
                    data-test="note-find-case"
                    @click="matchCase = !matchCase"
                >
                    <CaseSensitive />
                </Button>
            </Tip>
            <Tip text="Whole words only">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :class="{ 'bg-accent text-accent-foreground': wholeWord }"
                    :aria-pressed="wholeWord"
                    aria-label="Whole words only"
                    data-test="note-find-whole"
                    @click="wholeWord = !wholeWord"
                >
                    <WholeWord />
                </Button>
            </Tip>
            <Tip text="Previous (Shift+Enter)">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :disabled="total === 0"
                    aria-label="Previous match"
                    data-test="note-find-previous"
                    @click="go(-1)"
                >
                    <ChevronUp />
                </Button>
            </Tip>
            <Tip text="Next (Enter)">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :disabled="total === 0"
                    aria-label="Next match"
                    data-test="note-find-next"
                    @click="go(1)"
                >
                    <ChevronDown />
                </Button>
            </Tip>
            <Tip text="Close (Esc)">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Close find"
                    data-test="note-find-close"
                    @click="close"
                >
                    <X />
                </Button>
            </Tip>
        </div>

        <div
            v-if="editable && replacing"
            class="flex items-center gap-0.5 pl-8"
        >
            <input
                v-model="withWords"
                type="text"
                placeholder="Replace with"
                aria-label="Replace with"
                class="placeholder:text-muted-foreground h-8 min-w-0 flex-1 bg-transparent px-2 text-sm outline-none"
                data-test="note-find-with"
                @keydown.enter.exact.prevent="replaceOne"
            />
            <Tip text="Replace this one (Enter)">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :disabled="total === 0"
                    aria-label="Replace this one"
                    data-test="note-find-replace"
                    @click="replaceOne"
                >
                    <Replace />
                </Button>
            </Tip>
            <Tip text="Replace all">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :disabled="total === 0"
                    aria-label="Replace all"
                    data-test="note-find-replace-all"
                    @click="replaceEvery"
                >
                    <ReplaceAll />
                </Button>
            </Tip>
        </div>
    </div>
</template>
