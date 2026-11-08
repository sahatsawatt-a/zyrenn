<script setup lang="ts">
import { Paintbrush, Presentation } from '@lucide/vue';
import { computed, ref } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import InsertWords from '@/components/common/InsertWords.vue';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { Deck, DeckTheme } from '@/features/boards/deck/deck';
import { DECK_THEMES, deckLook } from '@/features/boards/deck/deck';
import type { FontFamily } from '@/features/boards/model/items';
import { FONT_CHOICES, FONT_FAMILIES } from '@/features/boards/model/items';
import ColourChip from '../inspector/ColourChip.vue';
import DeckDesigns from './DeckDesigns.vue';
import DeckThumb from './DeckThumb.vue';

// The deck the board's frames make, behind a button in the panel: one look
// for every slide (a design picked from a gallery, its typefaces and colours
// said over it), and what is written on each -- a header, a footer, its
// number. A change is made as it is chosen; putting the slides already drawn
// into the look is a button of its own, since it changes what is on them.
const props = defineProps<{ deck: Deck | null; side: 'top' | 'left' }>();
const emit = defineEmits<{
    update: [deck: Deck | null];
    restyle: [deck?: Deck | null];
}>();

const look = computed(() => deckLook(props.deck));

// The theme's colours, one at a time: seldom changed, so folded away
const coloursOpen = ref(false);

/** The deck with these said over it; anything emptied is taken away. */
const change = (patch: Partial<Deck>) => {
    const next: Record<string, unknown> = { ...props.deck, ...patch };

    for (const [key, value] of Object.entries(next)) {
        if (value === '' || value === false || value === undefined) {
            delete next[key];
        }
    }

    const deck = Object.keys(next).length ? (next as Deck) : null;

    emit('update', deck);

    return deck;
};

// The designs' gallery: beside the popover, not in it, the popover put
// away as it opens
const settingsOpen = ref(false);
const designsOpen = ref(false);

const showDesigns = () => {
    settingsOpen.value = false;
    designsOpen.value = true;
};

// A theme chosen is taken whole: its colours and typefaces, not those said
// over the last one's -- and the slides put in it, the new deck said with
// it as the board has not had it back yet
const pickTheme = (theme: DeckTheme, restyle: boolean) => {
    const next = change({
        theme: theme.id,
        background: undefined,
        ink: undefined,
        muted: undefined,
        accent: undefined,
        font: undefined,
        headingFont: undefined,
    });

    if (restyle) {
        emit('restyle', next);
    }
};

const FONTS = FONT_CHOICES;

const COLOURS = [
    { key: 'background', label: 'Background' },
    { key: 'ink', label: 'Words' },
    { key: 'muted', label: 'Header and footer' },
    { key: 'accent', label: 'Accent' },
] as const;

const text = (event: Event) => (event.target as HTMLInputElement).value;

// What a header or footer may name, put in where the cursor was in the one
// last used (the footer, before either)
const WORDS = [
    { word: '{n}', is: "the slide's number" },
    { word: '{count}', is: 'how many slides' },
    { word: '{section}', is: 'its part' },
    { word: '{title}', is: "the board's title" },
];
const headerBox = ref<HTMLInputElement | null>(null);
const footerBox = ref<HTMLInputElement | null>(null);
const lastBox = ref<'header' | 'footer'>('footer');
</script>

<template>
    <Popover v-model:open="settingsOpen">
        <PopoverTrigger as-child>
            <button
                type="button"
                class="inspector-wide"
                title="The look of every slide, and what is written on each"
                data-test="deck-open"
            >
                <Presentation class="size-3.5" />
                Deck: theme, header and footer
            </button>
        </PopoverTrigger>
        <PopoverContent
            :side="side"
            align="start"
            :collision-padding="8"
            class="max-h-(--reka-popover-content-available-height) w-72 overflow-y-auto p-3"
        >
            <div class="space-y-3" data-test="deck-settings">
                <div class="space-y-1.5">
                    <p class="inspector-label">Design</p>
                    <button
                        type="button"
                        class="deck-current"
                        title="Pick a design: a background, colours, typefaces and art for each kind of slide"
                        data-test="deck-designs-open"
                        @click="showDesigns"
                    >
                        <span class="w-16 shrink-0 overflow-hidden rounded-sm">
                            <DeckThumb :deck="deck ?? {}" kind="title" />
                        </span>
                        <span class="min-w-0 flex-1 truncate">{{
                            look.label
                        }}</span>
                        <span class="text-muted-foreground">Change…</span>
                    </button>
                </div>

                <div class="grid grid-cols-2 gap-2">
                    <div class="space-y-1">
                        <p class="inspector-label">Titles</p>
                        <Select
                            :model-value="look.headingFont"
                            @update:model-value="
                                change({ headingFont: $event as FontFamily })
                            "
                        >
                            <SelectTrigger
                                class="w-full"
                                size="sm"
                                data-test="deck-heading-font"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem
                                    v-for="font in FONTS"
                                    :key="font.value"
                                    :value="font.value"
                                    :style="{
                                        fontFamily: FONT_FAMILIES[font.value],
                                    }"
                                    >{{ font.label }}</SelectItem
                                >
                            </SelectContent>
                        </Select>
                    </div>
                    <div class="space-y-1">
                        <p class="inspector-label">Text</p>
                        <Select
                            :model-value="look.font"
                            @update:model-value="
                                change({ font: $event as FontFamily })
                            "
                        >
                            <SelectTrigger
                                class="w-full"
                                size="sm"
                                data-test="deck-font"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem
                                    v-for="font in FONTS"
                                    :key="font.value"
                                    :value="font.value"
                                    :style="{
                                        fontFamily: FONT_FAMILIES[font.value],
                                    }"
                                    >{{ font.label }}</SelectItem
                                >
                            </SelectContent>
                        </Select>
                    </div>
                </div>

                <!-- The theme's colours, one at a time: seldom changed -->
                <FoldSection v-model:open="coloursOpen" title="Colours">
                    <div class="grid grid-cols-2 gap-x-2">
                        <label
                            v-for="colour in COLOURS"
                            :key="colour.key"
                            class="flex items-center gap-1 text-xs"
                        >
                            <ColourChip
                                :colour="look[colour.key]"
                                :label="colour.label"
                                :side="side"
                                @pick="change({ [colour.key]: $event })"
                            />
                            {{ colour.label }}
                        </label>
                    </div>
                </FoldSection>

                <label class="block space-y-1">
                    <span class="inspector-label">Header</span>
                    <input
                        class="w-full rounded-md border bg-transparent px-2 py-1 text-xs"
                        maxlength="200"
                        ref="headerBox"
                        placeholder="e.g. {section}"
                        :value="deck?.header ?? ''"
                        data-test="deck-header"
                        @focus="lastBox = 'header'"
                        @change="change({ header: text($event) })"
                    />
                </label>
                <label class="block space-y-1">
                    <span class="inspector-label">Footer</span>
                    <input
                        class="w-full rounded-md border bg-transparent px-2 py-1 text-xs"
                        maxlength="200"
                        ref="footerBox"
                        placeholder="e.g. {title} · Source: …"
                        :value="deck?.footer ?? ''"
                        data-test="deck-footer"
                        @focus="lastBox = 'footer'"
                        @change="change({ footer: text($event) })"
                    />
                </label>
                <InsertWords
                    :into="() => (lastBox === 'header' ? headerBox : footerBox)"
                    :words="WORDS"
                />
                <p class="inspector-hint">
                    {n} the slide's number, {count} how many, {section} its
                    part, {title} the board's title.
                </p>

                <label class="inspector-switch">
                    Number the slides
                    <Switch
                        :model-value="!!deck?.numbers"
                        data-test="deck-numbers"
                        @update:model-value="change({ numbers: $event })"
                    />
                </label>

                <button
                    type="button"
                    class="inspector-wide"
                    title="Every slide in the deck's background, and the words on them in its typefaces and colours"
                    data-test="deck-restyle"
                    @click="emit('restyle')"
                >
                    <Paintbrush class="size-3.5" />
                    Put every slide in this look
                </button>
            </div>
        </PopoverContent>
    </Popover>
    <DeckDesigns
        v-model:open="designsOpen"
        :current="look.id"
        @pick="pickTheme"
    />
</template>

<style scoped>
.deck-current {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.5rem;
    padding: 0.25rem;
    font-size: 0.75rem;
    text-align: left;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
}
.deck-current:hover {
    background-color: var(--muted);
}
</style>
