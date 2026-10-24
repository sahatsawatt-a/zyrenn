<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { loadFont } from '../drawing/fonts';
import type { DeckTheme } from './deck';
import { DECK_THEMES } from './deck';
import DeckThumb from './DeckThumb.vue';

// The deck's designs, as PowerPoint shows its own: each a title slide and
// another in small, its name and what it is like. One picked is the deck's
// at once -- and the slides already made are put in it, unless asked not to.
defineProps<{ current: string }>();
const emit = defineEmits<{ pick: [theme: DeckTheme, restyle: boolean] }>();
const open = defineModel<boolean>('open', { required: true });

const restyle = ref(true);

const designed = computed(() => DECK_THEMES.filter((theme) => theme.masters));
const plain = computed(() => DECK_THEMES.filter((theme) => !theme.masters));

// Their typefaces fetched when they are first shown, to be seen in them
watch(open, (now) => {
    if (now) {
        new Set(DECK_THEMES.flatMap((t) => [t.font, t.headingFont])).forEach(
            (family) => void loadFont(family),
        );
    }
});

const pick = (theme: DeckTheme) => {
    emit('pick', theme, restyle.value);
    open.value = false;
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="max-h-[90dvh] overflow-y-auto sm:max-w-3xl"
            data-test="deck-designs"
        >
            <DialogHeader>
                <DialogTitle>Designs</DialogTitle>
                <DialogDescription>
                    A background, colours, typefaces and art for each kind of
                    slide.
                </DialogDescription>
            </DialogHeader>

            <label class="inspector-switch text-sm">
                Put the slides already made in it
                <Switch v-model="restyle" data-test="deck-designs-restyle" />
            </label>

            <div class="grid gap-3 sm:grid-cols-2">
                <button
                    v-for="theme in designed"
                    :key="theme.id"
                    type="button"
                    class="deck-design"
                    :class="{ 'is-on': current === theme.id }"
                    :data-test="`deck-theme-${theme.id}`"
                    @click="pick(theme)"
                >
                    <span class="grid grid-cols-2 gap-1.5">
                        <DeckThumb
                            :deck="{ theme: theme.id }"
                            kind="title"
                            class="deck-design-slide"
                        />
                        <DeckThumb
                            :deck="{ theme: theme.id }"
                            kind="content"
                            class="deck-design-slide"
                        />
                    </span>
                    <span class="block text-sm font-medium">{{
                        theme.label
                    }}</span>
                    <span class="text-muted-foreground block text-xs">{{
                        theme.about
                    }}</span>
                </button>
            </div>

            <p class="inspector-label pt-1">Plain</p>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <button
                    v-for="theme in plain"
                    :key="theme.id"
                    type="button"
                    class="deck-design"
                    :class="{ 'is-on': current === theme.id }"
                    :data-test="`deck-theme-${theme.id}`"
                    @click="pick(theme)"
                >
                    <DeckThumb
                        :deck="{ theme: theme.id }"
                        kind="content"
                        class="deck-design-slide"
                    />
                    <span class="block text-xs font-medium">{{
                        theme.label
                    }}</span>
                </button>
            </div>
        </DialogContent>
    </Dialog>
</template>

<style scoped>
.deck-design {
    display: block;
    padding: 0.375rem;
    text-align: left;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
}
.deck-design:hover {
    background: var(--accent);
}
.deck-design.is-on {
    outline: 2px solid var(--primary);
    outline-offset: 1px;
}
.deck-design > * + * {
    margin-top: 0.375rem;
}
.deck-design-slide {
    overflow: hidden;
    border-radius: 0.25rem;
    box-shadow: 0 0 0 1px var(--border);
}
</style>
