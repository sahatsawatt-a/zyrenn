<script setup lang="ts">
import { Image as ImageIcon, Plus, Trash2, X } from '@lucide/vue';
import { ref } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import { Button } from '@/components/ui/button';
import DriveFileDialog from '@/features/chat/components/DriveFileDialog.vue';
import ColourChip from '@/features/boards/inspector/ColourChip.vue';
import type { DriveFile } from '@/lib/drive';
import {
    newSticker,
    newWords,
    STICKERS,
    TEMPLATES,
} from '@/lib/graphic/designs';
import type { Background, Page, Size } from '@/lib/graphic/designs';
import { FONTS, newPicture, newShape, SHAPES } from '@/lib/graphic/layers';
import type { Layer, ShapeKind } from '@/lib/graphic/layers';
import type { Brand } from '@/lib/graphics';

// A design's own tools, beside its page: a template for the page, its
// background, elements to add (words, shapes, stickers), and the space's
// brand kit -- its colours, fonts and logos, put on what is chosen with a
// click, and set here for every design of the space.

const props = defineProps<{
    page: Page;
    size: Size;
    brand: Brand;
    editable: boolean;
    /** The layer chosen, which a brand colour or font is put on. */
    chosen: Layer | null;
}>();
const emit = defineEmits<{
    background: [background: Background];
    add: [layer: Layer];
    template: [page: Page];
    change: [patch: Partial<Layer>];
    brand: [brand: Brand];
}>();

const picking = ref<'background' | 'logo' | null>(null);

const picked = (file: DriveFile) => {
    const src = `/drive/files/${file.ref_id}`;

    if (picking.value === 'background') {
        emit('background', { ...props.page.background, photo: src });
    } else if (picking.value === 'logo') {
        emit('brand', {
            ...props.brand,
            logos: [...props.brand.logos, { src, name: file.name }],
        });
    }
};

const setBackground = (patch: Partial<Background>) => {
    const made = { ...props.page.background, ...patch };

    for (const key of ['fade', 'photo'] as const) {
        if (!made[key]) {
            delete made[key];
        }
    }

    emit('background', made);
};

/** A brand colour on what is chosen: words' colour, a shape's fill; else the background. */
const useColour = (colour: string) => {
    if (props.chosen?.kind === 'text') {
        emit('change', { colour });
    } else if (props.chosen?.kind === 'shape') {
        emit(
            'change',
            props.chosen.fill ? { fill: colour } : { stroke: colour },
        );
    } else {
        setBackground({ colour, fade: undefined });
    }
};

const fontName = (id: string) =>
    FONTS.find((font) => font.id === id)?.label ?? id;
const newBrandColour = ref('#7c3aed');
const newBrandFont = ref('display');
</script>

<template>
    <div class="flex flex-col gap-4" data-test="design-panel">
        <!-- A template for this page -->
        <FoldSection
            title="Templates"
            hint="for this page"
            data-test="design-templates"
        >
            <div class="mt-2 grid grid-cols-2 gap-1.5">
                <button
                    v-for="template in TEMPLATES"
                    :key="template.id"
                    type="button"
                    class="hover:bg-accent rounded-md border px-2 py-2 text-left text-xs disabled:opacity-50"
                    :disabled="!editable"
                    :data-test="`design-template-${template.id}`"
                    @click="emit('template', template.make(size))"
                >
                    {{ template.label }}
                </button>
            </div>
            <p class="text-muted-foreground mt-2 text-xs">
                It takes the place of what is on this page: Ctrl+Z puts it back.
            </p>
        </FoldSection>

        <!-- The background -->
        <section class="flex flex-col gap-2" data-test="design-background">
            <h3 class="text-xs font-medium">Background</h3>
            <div class="flex flex-wrap items-center gap-2 text-xs">
                <ColourChip
                    :colour="page.background.colour"
                    label="Background colour"
                    side="left"
                    @pick="setBackground({ colour: $event })"
                />
                <label class="flex items-center gap-1.5">
                    <input
                        type="checkbox"
                        :checked="!!page.background.fade"
                        :disabled="!editable"
                        data-test="design-fade"
                        @change="
                            setBackground({
                                fade: page.background.fade
                                    ? undefined
                                    : '#ffffff',
                            })
                        "
                    />
                    Fade to
                </label>
                <ColourChip
                    v-if="page.background.fade"
                    :colour="page.background.fade"
                    label="Colour it fades to"
                    side="left"
                    @pick="setBackground({ fade: $event })"
                />
                <Button
                    variant="outline"
                    size="sm"
                    class="h-7 text-xs"
                    :disabled="!editable"
                    data-test="design-background-photo"
                    @click="picking = 'background'"
                >
                    <ImageIcon class="size-3.5" />
                    {{ page.background.photo ? 'Another photo' : 'A photo' }}
                </Button>
                <Button
                    v-if="page.background.photo"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Take the photo off"
                    @click="setBackground({ photo: undefined })"
                >
                    <X class="size-3.5" />
                </Button>
            </div>
        </section>

        <!-- Elements -->
        <section class="flex flex-col gap-2" data-test="design-elements">
            <h3 class="text-xs font-medium">Elements</h3>
            <div class="grid grid-cols-3 gap-1">
                <Button
                    v-for="kind in ['heading', 'subheading', 'body'] as const"
                    :key="kind"
                    variant="outline"
                    size="sm"
                    class="text-xs capitalize"
                    :disabled="!editable"
                    :data-test="`design-add-${kind}`"
                    @click="emit('add', newWords(size, kind))"
                >
                    {{ kind === 'body' ? 'Text' : kind }}
                </Button>
            </div>
            <div class="flex flex-wrap gap-1">
                <Button
                    v-for="each in SHAPES"
                    :key="each.id"
                    variant="ghost"
                    size="sm"
                    class="h-7 px-2 text-xs"
                    :disabled="!editable"
                    :data-test="`design-shape-${each.id}`"
                    @click="emit('add', newShape(size, each.id as ShapeKind))"
                >
                    {{ each.label }}
                </Button>
            </div>
            <div class="grid grid-cols-10 gap-0.5" aria-label="Stickers">
                <button
                    v-for="emoji in STICKERS"
                    :key="emoji"
                    type="button"
                    class="hover:bg-accent rounded p-1 text-lg leading-none disabled:opacity-50"
                    :disabled="!editable"
                    :aria-label="`Sticker ${emoji}`"
                    data-test="design-sticker"
                    @click="emit('add', newSticker(size, emoji))"
                >
                    {{ emoji }}
                </button>
            </div>
        </section>

        <!-- The brand kit -->
        <section class="flex flex-col gap-2" data-test="brand-kit">
            <h3 class="text-xs font-medium">Brand kit</h3>
            <p class="text-muted-foreground -mt-1 text-xs">
                Click a colour or a font to put it on what is chosen; a logo to
                add it. Kept for every design here.
            </p>
            <div class="flex flex-wrap items-center gap-1">
                <div
                    v-for="colour in brand.colours"
                    :key="colour"
                    class="group relative"
                >
                    <button
                        type="button"
                        class="size-7 rounded-md border"
                        :style="{ background: colour }"
                        :aria-label="`Use ${colour}`"
                        :title="colour"
                        data-test="brand-colour"
                        @click="useColour(colour)"
                    />
                    <button
                        v-if="editable"
                        type="button"
                        class="bg-background absolute -top-1.5 -right-1.5 hidden rounded-full border p-0.5 group-hover:block"
                        :aria-label="`Take ${colour} out of the kit`"
                        @click="
                            emit('brand', {
                                ...brand,
                                colours: brand.colours.filter(
                                    (each) => each !== colour,
                                ),
                            })
                        "
                    >
                        <X class="size-2.5" />
                    </button>
                </div>
                <template v-if="editable">
                    <ColourChip
                        :colour="newBrandColour"
                        label="A colour for the kit"
                        side="left"
                        @pick="newBrandColour = $event"
                    />
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Add this colour to the kit"
                        data-test="brand-add-colour"
                        @click="
                            emit('brand', {
                                ...brand,
                                colours: [...brand.colours, newBrandColour],
                            })
                        "
                    >
                        <Plus class="size-3.5" />
                    </Button>
                </template>
            </div>
            <div class="flex flex-wrap items-center gap-1">
                <span
                    v-for="font in brand.fonts"
                    :key="font"
                    class="inline-flex items-center gap-0.5 rounded-md border text-xs"
                >
                    <button
                        type="button"
                        class="hover:bg-accent px-2 py-1"
                        data-test="brand-font"
                        :disabled="chosen?.kind !== 'text'"
                        @click="emit('change', { font })"
                    >
                        {{ fontName(font) }}
                    </button>
                    <button
                        v-if="editable"
                        type="button"
                        class="hover:bg-accent px-1 py-1"
                        :aria-label="`Take ${fontName(font)} out of the kit`"
                        @click="
                            emit('brand', {
                                ...brand,
                                fonts: brand.fonts.filter(
                                    (each) => each !== font,
                                ),
                            })
                        "
                    >
                        <X class="size-3" />
                    </button>
                </span>
                <template v-if="editable">
                    <select
                        v-model="newBrandFont"
                        class="border-input bg-background h-7 rounded-md border px-1 text-xs"
                        aria-label="A font for the kit"
                    >
                        <option
                            v-for="font in FONTS"
                            :key="font.id"
                            :value="font.id"
                        >
                            {{ font.label }}
                        </option>
                    </select>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Add this font to the kit"
                        data-test="brand-add-font"
                        @click="
                            emit('brand', {
                                ...brand,
                                fonts: [...brand.fonts, newBrandFont],
                            })
                        "
                    >
                        <Plus class="size-3.5" />
                    </Button>
                </template>
            </div>
            <div class="flex flex-wrap items-center gap-1">
                <div
                    v-for="logo in brand.logos"
                    :key="logo.src"
                    class="group relative"
                >
                    <button
                        type="button"
                        class="bg-muted size-12 overflow-hidden rounded-md border"
                        :aria-label="`Add ${logo.name || 'the logo'}`"
                        :disabled="!editable"
                        data-test="brand-logo"
                        @click="
                            emit(
                                'add',
                                newPicture(size, logo.src, logo.name || 'Logo'),
                            )
                        "
                    >
                        <img
                            :src="logo.src"
                            alt=""
                            class="size-full object-contain"
                        />
                    </button>
                    <button
                        v-if="editable"
                        type="button"
                        class="bg-background absolute -top-1.5 -right-1.5 hidden rounded-full border p-0.5 group-hover:block"
                        :aria-label="`Take ${logo.name || 'the logo'} out of the kit`"
                        @click="
                            emit('brand', {
                                ...brand,
                                logos: brand.logos.filter(
                                    (each) => each.src !== logo.src,
                                ),
                            })
                        "
                    >
                        <Trash2 class="size-2.5" />
                    </button>
                </div>
                <Button
                    v-if="editable"
                    variant="outline"
                    size="sm"
                    class="h-12 text-xs"
                    data-test="brand-add-logo"
                    @click="picking = 'logo'"
                >
                    <Plus class="size-3.5" /> Logo
                </Button>
            </div>
        </section>

        <DriveFileDialog
            :open="picking !== null"
            kind="image"
            :title="
                picking === 'logo'
                    ? 'A logo for the brand kit'
                    : 'A photo for the background'
            "
            description="From the Drive, newest first."
            @update:open="!$event && (picking = null)"
            @pick="picked"
        />
    </div>
</template>
