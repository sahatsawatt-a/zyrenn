<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import {
    Clapperboard,
    FileImage,
    LayoutTemplate,
    Music,
    Palette,
    Plus,
    Trash2,
    Video,
} from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import PageHeader from '@/components/common/PageHeader.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SIDES, SIZES, TEMPLATES } from '@/lib/graphic/designs';
import { deleteGraphic, makeGraphic } from '@/lib/graphics';
import type { GraphicCard } from '@/lib/graphics';
import { owned } from '@/lib/projects';
import { show as showGraphic } from '@/routes/graphics';
import { index as mediaIndex } from '@/routes/media';
import { index as projectMediaIndex } from '@/routes/projects/media';

// The Media app's Graphics: the space's designs, newest first, and a new
// one started at a size -- a post, a story, a slide, a page of A4, or any
// size -- blank or from a template.

const props = defineProps<{
    graphics: GraphicCard[];
    editable: boolean;
}>();

const media = owned(mediaIndex, projectMediaIndex);

const tabs = [
    { value: 'all' as const, label: 'All', test: 'media-all' },
    {
        value: 'video' as const,
        label: 'Videos',
        icon: Video,
        test: 'media-videos',
    },
    {
        value: 'audio' as const,
        label: 'Sounds',
        icon: Music,
        test: 'media-sounds',
    },
    {
        value: 'image' as const,
        label: 'Photos',
        icon: FileImage,
        test: 'media-photos',
    },
    {
        value: 'graphics' as const,
        label: 'Graphics',
        icon: Palette,
        count: props.graphics.length,
        test: 'media-graphics',
    },
];
type Tab = (typeof tabs)[number]['value'];

const choose = (tab: Tab) => {
    if (tab !== 'graphics') {
        router.visit(media.url({ query: tab === 'all' ? {} : { kind: tab } }));
    }
};

// ------------------------------------------------------------ A new one
const starting = ref(false);
const sizeId = ref(SIZES[0].id);
const custom = ref({ width: 1080, height: 1080 });
const templateId = ref<string>('blank');
const name = ref('');
const making = ref(false);

const size = computed(() =>
    sizeId.value === 'custom'
        ? {
              width: Math.round(
                  Math.min(
                      SIDES.most,
                      Math.max(SIDES.least, Number(custom.value.width) || 0),
                  ),
              ),
              height: Math.round(
                  Math.min(
                      SIDES.most,
                      Math.max(SIDES.least, Number(custom.value.height) || 0),
                  ),
              ),
              label: 'Custom size',
          }
        : SIZES.find((each) => each.id === sizeId.value)!,
);

const start = async () => {
    making.value = true;

    try {
        const template = TEMPLATES.find((each) => each.id === templateId.value);
        const { url } = await makeGraphic({
            name:
                name.value.trim() ||
                `${template?.label ?? 'Design'} · ${size.value.label}`,
            width: size.value.width,
            height: size.value.height,
            ...(template ? { pages: [template.make(size.value)] } : {}),
        });
        router.visit(url);
    } catch (thrown) {
        toast.error((thrown as Error).message);
        making.value = false;
    }
};

const remove = async (graphic: GraphicCard) => {
    if (
        !window.confirm(`Delete “${graphic.name}”? It can’t be brought back.`)
    ) {
        return;
    }

    try {
        await deleteGraphic(graphic.ref_id);
        router.reload({ only: ['graphics'] });
    } catch (thrown) {
        toast.error((thrown as Error).message);
    }
};

const when = (at: string | null) =>
    at
        ? new Date(at).toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'short',
          })
        : '';
</script>

<template>
    <Head title="Graphics" />

    <div class="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
        <PageHeader
            :icon="Clapperboard"
            title="Media editor"
            description="Posts, stories, slides and pages of A4: words, shapes, pictures and paint over a background, made from a template or from nothing."
        />

        <div class="flex flex-wrap items-center gap-2">
            <SegmentTabs
                model-value="graphics"
                :options="tabs"
                label="What to show"
                @update:model-value="choose"
            />
            <Button
                v-if="editable"
                class="ml-auto"
                data-test="graphic-new"
                @click="starting = true"
            >
                <Plus class="size-4" /> New design
            </Button>
        </div>

        <div
            v-if="!graphics.length"
            class="text-muted-foreground flex flex-col items-center gap-2 rounded-lg border border-dashed p-10 text-center text-sm"
        >
            <LayoutTemplate class="size-8" />
            No designs here yet. Start one at the size of an Instagram post, a
            story, a slide or a page of A4.
        </div>

        <div
            v-else
            class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
            data-test="graphic-list"
        >
            <div
                v-for="graphic in graphics"
                :key="graphic.ref_id"
                class="group bg-card relative overflow-hidden rounded-lg border"
                data-test="graphic-card"
                :data-graphic="graphic.name"
            >
                <button
                    type="button"
                    class="block w-full text-left"
                    @click="router.visit(showGraphic.url(graphic.ref_id))"
                >
                    <div
                        class="bg-muted flex aspect-square items-center justify-center overflow-hidden"
                    >
                        <img
                            v-if="graphic.preview"
                            :src="graphic.preview"
                            alt=""
                            class="max-h-full max-w-full object-contain"
                        />
                        <Palette v-else class="text-muted-foreground size-8" />
                    </div>
                    <div class="p-2">
                        <p class="truncate text-sm font-medium">
                            {{ graphic.name }}
                        </p>
                        <p class="text-muted-foreground text-xs">
                            {{ graphic.width }} × {{ graphic.height }} ·
                            {{ graphic.pages }}
                            {{ graphic.pages === 1 ? 'page' : 'pages' }} ·
                            {{ when(graphic.updated_at) }}
                        </p>
                    </div>
                </button>
                <Button
                    v-if="editable"
                    variant="secondary"
                    size="icon-sm"
                    class="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
                    :aria-label="`Delete ${graphic.name}`"
                    data-test="graphic-delete"
                    @click="remove(graphic)"
                >
                    <Trash2 class="size-3.5" />
                </Button>
            </div>
        </div>
    </div>

    <Dialog v-model:open="starting">
        <DialogContent
            class="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"
            data-test="graphic-start"
        >
            <DialogHeader>
                <DialogTitle>A new design</DialogTitle>
                <DialogDescription
                    >Choose its size, then start blank or from a
                    template.</DialogDescription
                >
            </DialogHeader>

            <div class="grid gap-4">
                <section>
                    <h3 class="mb-2 text-xs font-medium">Size</h3>
                    <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        <button
                            v-for="each in [
                                ...SIZES,
                                {
                                    id: 'custom',
                                    label: 'Custom size',
                                    width: 0,
                                    height: 0,
                                    group: '',
                                },
                            ]"
                            :key="each.id"
                            type="button"
                            class="rounded-md border px-2 py-1.5 text-left text-xs"
                            :class="
                                sizeId === each.id
                                    ? 'border-primary bg-primary/10'
                                    : 'hover:bg-accent'
                            "
                            :data-test="`graphic-size-${each.id}`"
                            @click="sizeId = each.id"
                        >
                            <span class="block font-medium">{{
                                each.label
                            }}</span>
                            <span
                                v-if="each.width"
                                class="text-muted-foreground"
                                >{{ each.width }} × {{ each.height }}</span
                            >
                        </button>
                    </div>
                    <div
                        v-if="sizeId === 'custom'"
                        class="mt-2 flex items-center gap-2 text-xs"
                    >
                        <Input
                            v-model.number="custom.width"
                            type="number"
                            class="h-8 w-24"
                            aria-label="Width in pixels"
                            data-test="graphic-custom-width"
                        />
                        ×
                        <Input
                            v-model.number="custom.height"
                            type="number"
                            class="h-8 w-24"
                            aria-label="Height in pixels"
                            data-test="graphic-custom-height"
                        />
                        px
                    </div>
                </section>
                <section>
                    <h3 class="mb-2 text-xs font-medium">Start from</h3>
                    <div class="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                        <button
                            v-for="each in [
                                { id: 'blank', label: 'Blank' },
                                ...TEMPLATES,
                            ]"
                            :key="each.id"
                            type="button"
                            class="rounded-md border px-2 py-2 text-left text-xs"
                            :class="
                                templateId === each.id
                                    ? 'border-primary bg-primary/10'
                                    : 'hover:bg-accent'
                            "
                            :data-test="`graphic-template-${each.id}`"
                            @click="templateId = each.id"
                        >
                            {{ each.label }}
                        </button>
                    </div>
                </section>
                <div class="flex items-center gap-2">
                    <Input
                        v-model="name"
                        placeholder="Its name (you can change it later)"
                        class="h-9"
                        data-test="graphic-name"
                    />
                    <Button
                        :disabled="making"
                        data-test="graphic-create"
                        @click="start"
                        >Start</Button
                    >
                </div>
            </div>
        </DialogContent>
    </Dialog>
</template>
