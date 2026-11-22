<script setup lang="ts">
import { FileText, Image } from '@lucide/vue';
import { computed, ref } from 'vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { PdfPageKind } from '@/lib/drive';

// A digital PDF's pages and pictures (#77), as the Drive's dialog and the
// Lab's PDF tab show them: each page's own words, or what the page is
// instead, and the pictures it holds, each opened big when pressed.
const tab = defineModel<'text' | 'pictures'>('tab', { required: true });
const props = defineProps<{
    pages: { kind: PdfPageKind; text: string }[];
    pictures: { page: number; width: number; height: number; url: string }[];
}>();

const big = ref<number | null>(null);

// What a page without text of its own is
const LEFT: Record<Exclude<PdfPageKind, 'text'>, string> = {
    empty: 'Nothing on this page.',
    scan: 'A scan or a picture: its words aren’t text, so they aren’t read here. Reading scans comes later, in the Lab.',
    'ocr-layer':
        'A scan with words an earlier reader left hidden in it. They aren’t the page’s own, so they aren’t kept.',
};

const tabs = computed(() => [
    {
        value: 'text' as const,
        label: 'Text',
        icon: FileText,
        test: 'pdf-tab-text',
    },
    {
        value: 'pictures' as const,
        label: `Pictures (${props.pictures.length})`,
        icon: Image,
        test: 'pdf-tab-pictures',
    },
]);

const shown = computed(() =>
    big.value === null ? null : props.pictures[big.value],
);
</script>

<template>
    <SegmentTabs
        v-model="tab"
        :options="tabs"
        label="Show"
        class="shrink-0 self-start"
    />

    <!-- Each page's own text -->
    <div
        v-if="tab === 'text'"
        class="min-h-0 flex-1 overflow-y-auto rounded-xl border"
        data-test="pdf-text"
    >
        <section
            v-for="(page, at) in pages"
            :key="at"
            class="border-b px-4 py-3 last:border-b-0"
            :data-kind="page.kind"
            data-test="pdf-page"
        >
            <p class="text-muted-foreground mb-1 text-xs font-medium">
                Page {{ at + 1 }}
            </p>
            <p
                v-if="page.kind === 'text'"
                class="text-sm leading-relaxed whitespace-pre-wrap"
            >
                {{ page.text }}
            </p>
            <p v-else class="text-muted-foreground text-sm italic">
                {{ LEFT[page.kind] }}
            </p>
        </section>
    </div>

    <!-- The pictures it holds -->
    <div v-else class="min-h-0 flex-1 overflow-y-auto" data-test="pdf-pictures">
        <p
            v-if="!pictures.length"
            class="text-muted-foreground py-12 text-center text-sm"
        >
            It holds no pictures.
        </p>
        <div v-else class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <button
                v-for="(picture, n) in pictures"
                :key="n"
                type="button"
                class="bg-muted/40 hover:ring-primary flex flex-col overflow-hidden rounded-lg border text-left hover:ring-2"
                data-test="pdf-picture"
                @click="big = n"
            >
                <img
                    :src="picture.url"
                    :alt="`Picture ${n + 1}`"
                    loading="lazy"
                    class="aspect-[4/3] w-full object-contain"
                />
                <span class="text-muted-foreground px-2 py-1 text-xs">
                    Page {{ picture.page }} · {{ picture.width }}×{{
                        picture.height
                    }}
                </span>
            </button>
        </div>
    </div>

    <!-- One picture, big -->
    <Dialog
        :open="shown !== null"
        @update:open="(now: boolean) => !now && (big = null)"
    >
        <DialogContent class="sm:max-w-4xl" data-test="pdf-picture-big">
            <DialogHeader>
                <DialogTitle>Picture {{ (big ?? 0) + 1 }}</DialogTitle>
                <DialogDescription v-if="shown">
                    From page {{ shown.page }} · {{ shown.width }}×{{
                        shown.height
                    }}
                </DialogDescription>
            </DialogHeader>
            <img
                v-if="shown"
                :src="shown.url"
                :alt="`Picture ${(big ?? 0) + 1}`"
                class="max-h-[75dvh] w-full object-contain"
            />
        </DialogContent>
    </Dialog>
</template>
