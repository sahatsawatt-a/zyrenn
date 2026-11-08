<script setup lang="ts">
// Words a box fills in for itself ({name}, {n}, ...): each a small button
// that puts it in where the cursor was in that box, as if typed there --
// the box keeps its focus, and hears it as it hears typing.

const props = defineProps<{
    // The box they go in: the one in use now, where a screen has several
    into: () => HTMLInputElement | HTMLTextAreaElement | null | undefined;
    // Each word, and what it becomes
    words: { word: string; is: string }[];
}>();

function put(word: string) {
    const box = props.into();

    if (!box || box.disabled || box.readOnly) {
        return;
    }

    const from = box.selectionStart ?? box.value.length;
    const to = box.selectionEnd ?? from;

    box.focus();
    box.setRangeText(word, from, to, 'end');
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new Event('change', { bubbles: true }));
}
</script>

<template>
    <div class="flex flex-wrap items-center gap-1" data-test="insert-words">
        <span class="text-muted-foreground text-[11px]">Put in:</span>
        <button
            v-for="one in words"
            :key="one.word"
            type="button"
            class="hover:bg-muted rounded border px-1.5 py-0.5 font-mono text-[11px]"
            :title="one.is"
            :aria-label="`Put in ${one.word}: ${one.is}`"
            :data-word="one.word"
            data-test="insert-word"
            @mousedown.prevent
            @click="put(one.word)"
        >
            {{ one.word }}
        </button>
    </div>
</template>
