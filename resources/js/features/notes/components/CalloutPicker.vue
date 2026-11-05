<script setup lang="ts">
import type { Editor } from '@tiptap/vue-3';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import EmojiGrid from '@/components/common/EmojiGrid.vue';
import Tip from '@/components/common/Tip.vue';
import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from '@/components/ui/popover';
import { CALLOUT_COLORS, CALLOUT_PICK } from '../nodes/CalloutNode';

// A callout's emoji and background, opened by pressing its emoji. It stays open
// while trying colours, as each shows on the callout straight away.

const props = defineProps<{ editor: Editor }>();

const NAMES: Record<(typeof CALLOUT_COLORS)[number], string> = {
    gray: 'Gray',
    blue: 'Blue',
    green: 'Green',
    yellow: 'Yellow',
    orange: 'Orange',
    red: 'Red',
    purple: 'Purple',
    pink: 'Pink',
};

const open = ref(false);
const pos = ref<number | null>(null);
const rect = ref(new DOMRect());
const color = ref<string | null>(null);

const anchor = computed(() => ({
    getBoundingClientRect: () => rect.value,
}));

/** The callout being changed, if it is still where it was. */
const target = () => {
    const node =
        pos.value === null ? null : props.editor.state.doc.nodeAt(pos.value);

    return node?.type.name === 'callout' ? node : null;
};

const opened = (event: Event) => {
    const { detail } = event as CustomEvent<{ pos: number; rect: DOMRect }>;
    pos.value = detail.pos;
    rect.value = detail.rect;
    color.value = target()?.attrs.color ?? null;
    open.value = true;
};

// Kept from when it was there: by the time this goes, the editor may have gone
let listening: HTMLElement | null = null;

onMounted(() => {
    listening = props.editor.view.dom;
    listening.addEventListener(CALLOUT_PICK, opened);
});
onBeforeUnmount(() => listening?.removeEventListener(CALLOUT_PICK, opened));

const change = (attrs: Record<string, unknown>) => {
    const node = props.editor.isDestroyed ? null : target();

    if (!node || pos.value === null) {
        open.value = false;

        return;
    }

    const { tr } = props.editor.state;
    tr.setNodeMarkup(pos.value, undefined, { ...node.attrs, ...attrs });
    props.editor.view.dispatch(tr);
};

const pickColor = (next: string | null) => {
    color.value = next;
    change({ color: next });
};

const pickEmoji = (icon: string) => {
    change({ icon });
    open.value = false;
};
</script>

<template>
    <Popover v-model:open="open">
        <PopoverAnchor :reference="anchor" />
        <PopoverContent
            align="start"
            class="w-[min(19rem,calc(100vw-2rem))] p-2"
            data-callout-picker
            @open-auto-focus.prevent
        >
            <p class="text-muted-foreground mb-1 px-1 text-xs">Background</p>
            <div
                class="mb-2 flex flex-wrap gap-1"
                role="radiogroup"
                aria-label="Background"
            >
                <Tip text="Plain">
                    <button
                        type="button"
                        role="radio"
                        class="callout-swatch"
                        :aria-checked="color === null"
                        aria-label="Plain"
                        data-callout-color="none"
                        @click="pickColor(null)"
                    />
                </Tip>
                <Tip
                    v-for="one in CALLOUT_COLORS"
                    :key="one"
                    :text="NAMES[one]"
                >
                    <button
                        type="button"
                        role="radio"
                        class="callout-swatch"
                        :data-color="one"
                        :aria-checked="color === one"
                        :aria-label="NAMES[one]"
                        :data-callout-color="one"
                        @click="pickColor(one)"
                    />
                </Tip>
            </div>
            <p class="text-muted-foreground mb-1 px-1 text-xs">Emoji</p>
            <EmojiGrid @pick="pickEmoji" />
        </PopoverContent>
    </Popover>
</template>
