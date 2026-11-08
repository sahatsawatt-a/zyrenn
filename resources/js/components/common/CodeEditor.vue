<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import type { Language, Made } from '@/lib/codeEditor';

// A field for code: lines numbered and coloured, tags closed as they are
// opened, completions, folding, find (Ctrl+F) and Tab to indent. CodeMirror
// is fetched the first time one is shown, so pages without one don't carry
// it; until it is here, a plain box shows the text.
//
// It takes test data as the step settings' boxes do (data-takes-data): a
// part dropped on it, or clicked while it was the last one written in,
// goes in where the cursor is.

const props = withDefaults(
    defineProps<{
        modelValue: string;
        language?: Language;
        label: string;
        readonly?: boolean;
        wrap?: boolean;
        // What a {{ offers: names the test data gives, trigger.name and so on
        names?: string[];
        // Its height; "fill" takes what its parent gives it
        height?: number | 'fill';
        // Lines with something wrong (from 1), marked
        marks?: number[];
    }>(),
    {
        language: 'html',
        readonly: false,
        wrap: false,
        names: () => [],
        height: 280,
        marks: () => [],
    },
);

const emit = defineEmits<{
    'update:modelValue': [text: string];
    // The line the cursor is on (from 1)
    line: [line: number];
}>();

const box = useTemplateRef<HTMLElement>('box');
const ready = ref(false);
let made: Made | null = null;

onMounted(async () => {
    const { makeEditor } = await import('@/lib/codeEditor');

    if (!box.value) {
        return;
    }

    made = makeEditor(box.value, {
        text: props.modelValue,
        language: props.language,
        wrap: props.wrap,
        readonly: props.readonly,
        names: props.names,
        label: props.label,
        changed: (text) => emit('update:modelValue', text),
        moved: (line) => emit('line', line),
    });
    made.setMarks(props.marks);
    ready.value = true;
});

onBeforeUnmount(() => made?.view.destroy());

watch(
    () => props.modelValue,
    (text) => made?.setText(text),
);
watch(
    () => props.wrap,
    (on) => made?.setWrap(on),
);
watch(
    () => props.readonly,
    (on) => made?.setReadonly(on),
);
watch(
    () => props.names,
    (names) => made?.setNames(names),
);
watch(
    () => props.marks,
    (lines) => made?.setMarks(lines),
);

defineExpose({
    /** The cursor to a line (from 1), scrolled to; focused unless said. */
    goTo: (line: number, focus = true) => made?.goTo(line, focus),
    /** Text put in where the cursor is (a snippet chosen). */
    insert: (text: string) => made?.insert(text),
});

// A part of the test data clicked in (useDataInsert), where the cursor is
function take(event: Event) {
    made?.insert(String((event as CustomEvent<string>).detail));
}
</script>

<template>
    <div
        class="code-editor bg-background relative overflow-hidden rounded-md border"
        :class="height === 'fill' ? 'min-h-0 flex-1' : ''"
        :style="height === 'fill' ? undefined : { height: `${height}px` }"
        data-takes-data="template"
        data-code-editor
        @take-data="take"
    >
        <div ref="box" class="h-full" />
        <pre
            v-if="!ready"
            class="text-muted-foreground absolute inset-0 overflow-hidden p-3 font-mono text-xs leading-relaxed"
            >{{ modelValue }}</pre>
    </div>
</template>

<style scoped>
.code-editor :deep(.cm-editor) {
    height: 100%;
    font-size: 12.5px;
    background: transparent;
    color: var(--foreground);
}

.code-editor :deep(.cm-editor.cm-focused) {
    outline: none;
}

.code-editor:focus-within {
    border-color: var(--ring);
}

.code-editor :deep(.cm-scroller) {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    line-height: 1.6;
}

.code-editor :deep(.cm-gutters) {
    background: var(--muted);
    color: var(--muted-foreground);
    border-right: 1px solid var(--border);
}

.code-editor :deep(.cm-activeLine),
.code-editor :deep(.cm-activeLineGutter) {
    background: color-mix(in oklab, var(--muted) 60%, transparent);
}

.code-editor :deep(.cm-cursor) {
    border-left-color: var(--foreground);
}

.code-editor :deep(.cm-selectionBackground),
.code-editor :deep(.cm-focused .cm-selectionBackground) {
    background: color-mix(in oklab, var(--primary) 22%, transparent) !important;
}

.code-editor :deep(.cm-matchingBracket) {
    background: color-mix(in oklab, var(--primary) 18%, transparent);
    outline: 1px solid color-mix(in oklab, var(--primary) 45%, transparent);
}

.code-editor :deep(.cm-tooltip) {
    background: var(--popover);
    color: var(--popover-foreground);
    border: 1px solid var(--border);
    border-radius: 6px;
    overflow: hidden;
}

.code-editor :deep(.cm-tooltip-autocomplete ul li[aria-selected]) {
    background: var(--primary);
    color: var(--primary-foreground);
}

.code-editor :deep(.cm-panels) {
    background: var(--muted);
    color: var(--foreground);
    border-color: var(--border);
}

.code-editor :deep(.cm-panels input),
.code-editor :deep(.cm-panels button) {
    color: inherit;
}

.code-editor :deep(.cm-foldPlaceholder) {
    background: var(--muted);
    border-color: var(--border);
    color: var(--muted-foreground);
}

/* A line with something wrong in it (a design's) */
.code-editor :deep(.cm-wrong-line) {
    background: color-mix(in oklab, var(--destructive) 12%, transparent);
}

/* {{ formulas }}: what the test data fills in */
.code-editor :deep(.cm-formula),
.code-editor :deep(.cm-formula *) {
    color: #047857 !important;
    background: color-mix(in oklab, #10b981 14%, transparent);
    border-radius: 3px;
}

/* Colours, light; dark below */
.code-editor :deep(.tok-typeName),
.code-editor :deep(.tok-tagName) {
    color: #7c3aed;
}

.code-editor :deep(.tok-propertyName),
.code-editor :deep(.tok-attributeName) {
    color: #b45309;
}

.code-editor :deep(.tok-string),
.code-editor :deep(.tok-attributeValue) {
    color: #0369a1;
}

.code-editor :deep(.tok-comment) {
    color: var(--muted-foreground);
    font-style: italic;
}

.code-editor :deep(.tok-keyword),
.code-editor :deep(.tok-atom),
.code-editor :deep(.tok-bool) {
    color: #be185d;
}

.code-editor :deep(.tok-number) {
    color: #15803d;
}

.code-editor :deep(.tok-punctuation),
.code-editor :deep(.tok-angleBracket) {
    color: var(--muted-foreground);
}

:global(.dark) .code-editor :deep(.tok-typeName),
:global(.dark) .code-editor :deep(.tok-tagName) {
    color: #c4b5fd;
}

:global(.dark) .code-editor :deep(.tok-propertyName),
:global(.dark) .code-editor :deep(.tok-attributeName) {
    color: #fcd34d;
}

:global(.dark) .code-editor :deep(.tok-string),
:global(.dark) .code-editor :deep(.tok-attributeValue) {
    color: #7dd3fc;
}

:global(.dark) .code-editor :deep(.tok-keyword),
:global(.dark) .code-editor :deep(.tok-atom),
:global(.dark) .code-editor :deep(.tok-bool) {
    color: #f9a8d4;
}

:global(.dark) .code-editor :deep(.tok-number) {
    color: #86efac;
}

:global(.dark) .code-editor :deep(.cm-formula),
:global(.dark) .code-editor :deep(.cm-formula *) {
    color: #6ee7b7 !important;
}
</style>
