<script setup lang="ts">
import {
    AlignCenterHorizontal,
    AlignCenterVertical,
    AlignEndHorizontal,
    AlignEndVertical,
    AlignStartHorizontal,
    AlignStartVertical,
} from '@lucide/vue';
import type { Component } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import RangeField from '@/components/common/RangeField.vue';
import Tip from '@/components/common/Tip.vue';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { computed, useTemplateRef } from 'vue';
import { toast } from 'vue-sonner';
import { uploadToDrive } from '@/lib/drive';
import type { Align, Item, Typeface, VerticalAlign } from '../model/items';
import { FONT_CHOICES, fontCss } from '../model/items';
import { loadFont } from '../drawing/fonts';
import {
    FONT_FILE,
    fontNameOf,
    ownFonts,
    registerOwnFonts,
} from '../drawing/ownFonts';

// The words written on what is selected: where they sit in it, their type
// and size, the room round them, and whether they are light Markdown. Shown
// with the first label's settings; a change goes to every selected label.
const props = defineProps<{ label: Item }>();
const emit = defineEmits<{ update: [patch: Partial<Item>] }>();

const aligns: { value: Align; icon: Component; title: string }[] = [
    {
        value: 'left',
        icon: AlignStartVertical,
        title: 'Line the label up left',
    },
    {
        value: 'center',
        icon: AlignCenterVertical,
        title: 'Centre the label',
    },
    {
        value: 'right',
        icon: AlignEndVertical,
        title: 'Line the label up right',
    },
];

const verticalAligns: {
    value: VerticalAlign;
    icon: Component;
    title: string;
}[] = [
    {
        value: 'top',
        icon: AlignStartHorizontal,
        title: 'Put the label at the top',
    },
    {
        value: 'middle',
        icon: AlignCenterHorizontal,
        title: 'Put the label in the middle',
    },
    {
        value: 'bottom',
        icon: AlignEndHorizontal,
        title: 'Put the label at the bottom',
    },
];

// The board's typefaces, then the space's own fonts (#211), and a way to
// add one: a font file kept in the Drive of the space the board is in
const ADD_FONT = 'add-font';
const families = computed<{ value: Typeface; label: string }[]>(() => [
    ...FONT_CHOICES,
    ...ownFonts().map((font) => ({
        value: `font:${font.ref_id}` as Typeface,
        label: font.name,
    })),
]);
const fontInput = useTemplateRef<HTMLInputElement>('fontInput');

/** A font file chosen: kept in the Drive, and the words set in it. */
const addFont = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    input.value = '';

    if (!file) {
        return;
    }

    if (!FONT_FILE.test(file.name)) {
        toast.error(
            'That isn’t a font file: choose a .ttf, .otf, .woff or .woff2',
        );

        return;
    }

    try {
        const kept = await uploadToDrive(file);

        registerOwnFonts([
            { ref_id: kept.ref_id, name: fontNameOf(kept.name), url: kept.url },
        ]);
        await pickFont(`font:${kept.ref_id}`);
        toast(
            `${fontNameOf(kept.name)} is kept in the Drive, for this space’s boards`,
        );
    } catch {
        toast.error('Couldn’t keep that font in the Drive');
    }
};

/** The menu opened: the space's own fonts fetched, to show each in itself. */
const showFonts = (open: boolean) => {
    if (open) {
        ownFonts().forEach((font) => void loadFont(`font:${font.ref_id}`));
    }
};

/**
 * A typeface picked: one the app serves is fetched first, so the label is
 * measured -- and a box hugging its words sized -- in the font itself.
 */
const pickFont = async (fontFamily: Typeface | typeof ADD_FONT) => {
    if (fontFamily === ADD_FONT) {
        fontInput.value?.click();

        return;
    }

    await loadFont(fontFamily);
    emit('update', { fontFamily });
};

const round = (value: number) => Math.round(value);

/** A number set for every selected label, held to what makes sense. */
const onLabelNumber = (
    field: 'fontSize' | 'padding',
    least: number,
    most: number,
    value: number | null,
) => {
    if (value !== null && Number.isFinite(value)) {
        emit('update', { [field]: Math.min(most, Math.max(least, value)) });
    }
};
</script>

<template>
    <!-- Where the label sits in whatever it is written on -->
    <div v-if="label" class="inspector-align" data-test="align-config">
        <p class="inspector-label">Label</p>
        <div class="inspector-segments">
            <Tip
                v-for="option in aligns"
                :key="option.value"
                :text="option.title"
            >
                <button
                    type="button"
                    :aria-label="option.title"
                    :class="{ 'is-on': label.align === option.value }"
                    :data-test="`align-${option.value}`"
                    @click="emit('update', { align: option.value })"
                >
                    <component :is="option.icon" class="size-4" />
                </button>
            </Tip>
            <span class="inspector-divider" />
            <Tip
                v-for="option in verticalAligns"
                :key="option.value"
                :text="option.title"
            >
                <button
                    type="button"
                    :aria-label="option.title"
                    :class="{
                        'is-on': label.verticalAlign === option.value,
                    }"
                    :data-test="`valign-${option.value}`"
                    @click="emit('update', { verticalAlign: option.value })"
                >
                    <component :is="option.icon" class="size-4" />
                </button>
            </Tip>
        </div>

        <!-- Its type: face and size, room round it, light Markdown -->
        <div class="inspector-row" data-test="font-config">
            <Select
                :model-value="label.fontFamily"
                @update:model-value="pickFont($event as Typeface)"
                @update:open="showFonts"
            >
                <SelectTrigger
                    size="sm"
                    class="h-8 min-w-0 flex-1 px-2 text-xs"
                    aria-label="Font"
                    :style="{ fontFamily: fontCss(label.fontFamily) }"
                    data-test="prop-font"
                    :data-value="label.fontFamily"
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="option in families"
                        :key="option.value"
                        :value="option.value"
                        :style="{ fontFamily: fontCss(option.value) }"
                        :data-test="`font-${option.value}`"
                        >{{ option.label }}</SelectItem
                    >
                    <SelectItem
                        :value="ADD_FONT"
                        class="text-muted-foreground"
                        data-test="font-add"
                        >Add a font…</SelectItem
                    >
                </SelectContent>
            </Select>
            <input
                ref="fontInput"
                type="file"
                accept=".ttf,.otf,.woff,.woff2"
                class="hidden"
                data-test="font-file"
                @change="addFont"
            />
            <NumberField
                :model-value="round(label.fontSize)"
                label="Text size"
                :min="6"
                :max="400"
                :step="2"
                compact
                data-test="prop-font-size"
                @change="onLabelNumber('fontSize', 6, 400, $event)"
            />
        </div>
        <label class="inspector-slider">
            Padding
            <RangeField
                :model-value="round(label.padding)"
                label="Room between the edge and the words"
                :min="0"
                :max="Math.max(64, round(label.padding))"
                class="flex-1"
                data-test="prop-padding"
                @update:model-value="onLabelNumber('padding', 0, 200, $event)"
            />
        </label>
        <label
            class="inspector-switch"
            title="# heading, - bullet, **bold**, *italic*"
        >
            Markdown
            <Switch
                :model-value="label.rich"
                data-test="prop-rich"
                @update:model-value="emit('update', { rich: $event })"
            />
        </label>
    </div>
</template>

<style scoped>
.inspector-row {
    display: flex;
    gap: 0.375rem;
}
/* Keeps the two halves of the label controls apart */
.inspector-divider {
    width: 1px;
    height: 1.25rem;
    margin: 0 0.25rem;
    background-color: var(--border);
}
</style>
