<script setup lang="ts">
import {
    AlignCenterHorizontal,
    AlignCenterVertical,
    AlignCenter,
    AlignLeft,
    AlignRight,
    ArrowDown,
    ArrowUp,
    Bold,
    Brush,
    Copy,
    Eye,
    EyeOff,
    Image as ImageIcon,
    Italic,
    Lock,
    Strikethrough,
    Underline,
    LockOpen,
    Maximize,
    Minimize,
    Plus,
    Shapes,
    SlidersHorizontal,
    Trash2,
    Type,
    Upload,
} from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import RangeField from '@/components/common/RangeField.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import DriveFileDialog from '@/features/chat/components/DriveFileDialog.vue';
import ColourChip from '@/features/boards/inspector/ColourChip.vue';
import type { Filter } from '@/lib/graphic/filters';
import FiltersEditor from './FiltersEditor.vue';
import StyleEditor from './StyleEditor.vue';
import { IMAGE_MIMES, savePhotoPart } from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';
import { loadPicture } from '@/lib/graphic/fabric';
import {
    BLENDS,
    changed,
    copyOf,
    FONTS,
    MOST_LAYERS,
    newPicture,
    newShape,
    newText,
    SHAPES,
} from '@/lib/graphic/layers';
import type {
    Blend,
    Layer,
    Layers,
    ShapeKind,
    ShapeLayer,
    TextLayer,
} from '@/lib/graphic/layers';

// The layers over a photo, top first as other editors list them: added --
// words, a shape, a picture from the Drive or the computer -- chosen, shown
// or hidden, locked, put higher or lower, copied, taken away; and the chosen
// one's see-through, blend and its own settings. The photo itself is the
// last row, developed by the tools above it.

const props = withDefaults(
    defineProps<{
        /** The size layers are placed in: the developed photo's. */
        size: Layers['size'];
        /** What the picture under the layers is called: the photo, a page's background. */
        baseName?: string;
        /** It can be developed by the photo editor's tools. */
        developable?: boolean;
    }>(),
    { baseName: 'Photo', developable: true },
);
const items = defineModel<Layer[]>('items', { required: true });
const chosen = defineModel<string | null>('chosen', { default: null });
/** Filters on the photo itself. */
const photoFilters = defineModel<Filter[] | undefined>('photoFilters');
const emit = defineEmits<{
    /** A change has come to rest, for undo. */
    settle: [];
    /** To the tools that develop the photo itself. */
    develop: [];
}>();

const layer = computed(() =>
    items.value.find((each) => each.id === chosen.value),
);
const text = computed(() =>
    layer.value?.kind === 'text' ? (layer.value as TextLayer) : null,
);
const shape = computed(() =>
    layer.value?.kind === 'shape' ? (layer.value as ShapeLayer) : null,
);
/** Top first, as the list shows them. */
const listed = computed(() => [...items.value].reverse());

const full = computed(() => items.value.length >= MOST_LAYERS);

/** One layer changed; `settle` when the change is whole (not each step of a slider). */
const change = (id: string, patch: Partial<Layer>, settle = true) => {
    items.value = items.value.map((each) =>
        each.id === id ? changed(each, patch) : each,
    );

    if (settle) {
        emit('settle');
    }
};
const changeChosen = (patch: Partial<Layer>, settle = true) =>
    layer.value && change(layer.value.id, patch, settle);

const add = (made: Layer) => {
    if (full.value) {
        toast.error(`A photo holds at most ${MOST_LAYERS} layers.`);

        return;
    }

    items.value = [...items.value, made];
    chosen.value = made.id;
    emit('settle');
};

const addText = () => add(newText(props.size));
const addShape = (kind: ShapeKind) => add(newShape(props.size, kind));

// ---- pictures: from the Drive, from the computer, pasted

const picking = ref(false);
const pickedFromDrive = (file: DriveFile) =>
    add(newPicture(props.size, `/drive/files/${file.ref_id}`, file.name));

const fileInput = ref<HTMLInputElement>();
const uploading = ref(false);

/** A picture from the computer, kept in the Drive first: layers point at the Drive. */
const upload = async (file: File) => {
    if (!IMAGE_MIMES.includes(file.type)) {
        toast.error(`${file.name} isn’t a picture.`);

        return;
    }

    uploading.value = true;

    try {
        const kept = await savePhotoPart(file, file.name);
        add(newPicture(props.size, `/drive/files/${kept.ref_id}`, kept.name));
    } catch (thrown) {
        toast.error((thrown as Error).message);
    } finally {
        uploading.value = false;
    }
};

const uploaded = (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (file) {
        upload(file);
    }
};

defineExpose({ upload });

// ---- one layer

const remove = (id: string) => {
    items.value = items.value.filter((each) => each.id !== id);

    if (chosen.value === id) {
        chosen.value = null;
    }

    emit('settle');
};

const duplicate = (id: string) => {
    const at = items.value.findIndex((each) => each.id === id);

    if (at < 0 || full.value) {
        return;
    }

    const made = copyOf(items.value[at], props.size);
    items.value = [
        ...items.value.slice(0, at + 1),
        made,
        ...items.value.slice(at + 1),
    ];
    chosen.value = made.id;
    emit('settle');
};

/** Higher (towards the top) or lower in the stack. */
const move = (id: string, by: 1 | -1) => {
    const at = items.value.findIndex((each) => each.id === id);
    const to = at + by;

    if (at < 0 || to < 0 || to >= items.value.length) {
        return;
    }

    const now = [...items.value];
    [now[at], now[to]] = [now[to], now[at]];
    items.value = now;
    emit('settle');
};

/**
 * The chosen picture over the whole photo, cut at its edges as it must be
 * (`fill`) -- for two photos blended -- or whole inside it; in the middle,
 * straight.
 */
const fitToPhoto = async (fill: boolean) => {
    const chosenLayer = layer.value;

    if (chosenLayer?.kind !== 'picture') {
        return;
    }

    const picture = await loadPicture(chosenLayer.src);
    const across = props.size.width / picture.naturalWidth;
    const down = props.size.height / picture.naturalHeight;
    const scale = fill ? Math.max(across, down) : Math.min(across, down);
    change(chosenLayer.id, {
        x: props.size.width / 2,
        y: props.size.height / 2,
        angle: 0,
        scaleX: scale,
        scaleY: scale,
    });
};

/** In the middle of the photo, across or down. */
const centre = (across: boolean) =>
    changeChosen(
        across ? { x: props.size.width / 2 } : { y: props.size.height / 2 },
    );

const renaming = ref<string | null>(null);
const rename = (id: string, name: string) => {
    renaming.value = null;
    change(id, { name: name.trim() || 'Layer' });
};

const iconOf = (each: Layer) =>
    each.kind === 'text'
        ? Type
        : each.kind === 'shape'
          ? Shapes
          : each.kind === 'paint'
            ? Brush
            : ImageIcon;

/** Filters are drawn on pixels: pictures and paint. */
const filterable = computed(
    () => layer.value?.kind === 'picture' || layer.value?.kind === 'paint',
);

/** Ready-made looks for words, each a set of their settings. */
const TEXT_STYLES: { id: string; label: string; set: Partial<TextLayer> }[] = [
    {
        id: 'plain',
        label: 'Plain',
        set: {
            font: 'sans',
            bold: false,
            italic: false,
            outline: null,
            shadow: false,
            highlight: null,
            spacing: 0,
            style: undefined,
        },
    },
    {
        id: 'title',
        label: 'Big title',
        set: {
            font: 'display',
            bold: true,
            shadow: true,
            spacing: 20,
            outline: null,
            highlight: null,
        },
    },
    {
        id: 'thai',
        label: 'Thai headline',
        set: {
            font: 'display',
            bold: true,
            shadow: false,
            outline: '#000000',
            highlight: null,
        },
    },
    {
        id: 'caption',
        label: 'Caption on a band',
        set: {
            font: 'modern',
            bold: false,
            shadow: false,
            outline: null,
            colour: '#ffffff',
            highlight: '#111827',
        },
    },
    {
        id: 'quote',
        label: 'Quote',
        set: {
            font: 'elegant',
            italic: true,
            bold: false,
            shadow: true,
            outline: null,
            highlight: null,
            lineHeight: 1.3,
        },
    },
    {
        id: 'hand',
        label: 'Handwritten note',
        set: {
            font: 'hand',
            bold: true,
            shadow: false,
            outline: null,
            highlight: null,
        },
    },
    {
        id: 'neon',
        label: 'Neon',
        set: {
            font: 'modern',
            bold: true,
            colour: '#fdf4ff',
            shadow: false,
            outline: null,
            highlight: null,
            style: { glow: { colour: '#e879f9', opacity: 0.95, size: 24 } },
        },
    },
    {
        id: 'sticker',
        label: 'Sticker',
        set: {
            font: 'marker',
            bold: false,
            colour: '#111827',
            shadow: false,
            outline: null,
            highlight: null,
            style: {
                outline: { colour: '#ffffff', width: 14 },
                shadow: {
                    colour: '#000000',
                    opacity: 0.35,
                    blur: 8,
                    distance: 6,
                    angle: 60,
                },
            },
        },
    },
];

const applyTextStyle = (id: string) => {
    const found = TEXT_STYLES.find((each) => each.id === id);

    if (found) {
        changeChosen(found.set);
    }
};

/** The words in capitals, small letters, or each word begun with a capital. */
const recase = (how: 'upper' | 'lower' | 'title') => {
    const words = text.value?.text ?? '';
    changeChosen({
        text:
            how === 'upper'
                ? words.toLocaleUpperCase()
                : how === 'lower'
                  ? words.toLocaleLowerCase()
                  : words.replace(
                        /(^|\s)(\S)/g,
                        (_, space: string, first: string) =>
                            space + first.toLocaleUpperCase(),
                    ),
    });
};

const percent = (value: number) => `${Math.round(value)}%`;
</script>

<template>
    <div class="flex flex-col gap-4" data-test="layers-panel">
        <!-- Adding -->
        <section>
            <h3 class="mb-2 text-xs font-medium">Add a layer</h3>
            <div class="grid grid-cols-4 gap-1">
                <button
                    type="button"
                    class="hover:bg-accent flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-xs disabled:opacity-50"
                    :disabled="full"
                    data-test="layer-add-text"
                    @click="addText"
                >
                    <Type class="size-4" /> Words
                </button>
                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <button
                            type="button"
                            class="hover:bg-accent flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-xs disabled:opacity-50"
                            :disabled="full"
                            data-test="layer-add-shape"
                        >
                            <Shapes class="size-4" /> Shape
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                        <DropdownMenuItem
                            v-for="each in SHAPES"
                            :key="each.id"
                            :data-test="`layer-shape-${each.id}`"
                            @select="addShape(each.id)"
                        >
                            {{ each.label }}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                <button
                    type="button"
                    class="hover:bg-accent flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-xs disabled:opacity-50"
                    :disabled="full"
                    data-test="layer-add-drive"
                    @click="picking = true"
                >
                    <ImageIcon class="size-4" /> Drive
                </button>
                <button
                    type="button"
                    class="hover:bg-accent flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-xs disabled:opacity-50"
                    :disabled="full || uploading"
                    data-test="layer-add-upload"
                    @click="fileInput?.click()"
                >
                    <Upload class="size-4" />
                    {{ uploading ? 'Adding…' : 'Upload' }}
                </button>
            </div>
            <input
                ref="fileInput"
                type="file"
                :accept="IMAGE_MIMES.join(',')"
                class="hidden"
                data-test="layer-upload-input"
                @change="uploaded"
            />
            <p class="text-muted-foreground mt-1.5 text-xs">
                Or paste a picture (Ctrl+V). Double-click words on the photo to
                type in them.
            </p>
        </section>

        <!-- The stack, top first; the photo itself at the bottom -->
        <section>
            <h3 class="mb-1.5 text-xs font-medium">Layers</h3>
            <ul class="divide-y rounded-md border" data-test="layer-list">
                <li
                    v-for="each in listed"
                    :key="each.id"
                    class="flex items-center gap-1.5 px-1.5 py-1"
                    :class="chosen === each.id && 'bg-primary/10'"
                    :data-test="`layer-${each.id}`"
                    :data-layer-name="each.name"
                >
                    <Tip :text="each.hidden ? 'Show it' : 'Hide it'">
                        <button
                            type="button"
                            class="text-muted-foreground hover:text-foreground rounded p-1"
                            :aria-label="
                                each.hidden
                                    ? `Show ${each.name}`
                                    : `Hide ${each.name}`
                            "
                            data-test="layer-eye"
                            @click="change(each.id, { hidden: !each.hidden })"
                        >
                            <EyeOff v-if="each.hidden" class="size-3.5" />
                            <Eye v-else class="size-3.5" />
                        </button>
                    </Tip>
                    <component
                        :is="iconOf(each)"
                        class="text-muted-foreground size-3.5 shrink-0"
                    />
                    <Input
                        v-if="renaming === each.id"
                        :model-value="each.name"
                        class="h-7 flex-1 text-xs"
                        autofocus
                        data-test="layer-name"
                        @keydown.enter="
                            rename(
                                each.id,
                                ($event.target as HTMLInputElement).value,
                            )
                        "
                        @blur="
                            rename(
                                each.id,
                                ($event.target as HTMLInputElement).value,
                            )
                        "
                    />
                    <button
                        v-else
                        type="button"
                        class="min-w-0 flex-1 truncate py-1 text-left text-xs"
                        :class="each.hidden && 'text-muted-foreground'"
                        :title="`${each.name} (double-click to rename)`"
                        data-test="layer-choose"
                        @click="chosen = each.id"
                        @dblclick="renaming = each.id"
                    >
                        {{ each.name || 'Layer' }}
                    </button>
                    <Tip
                        :text="
                            each.locked
                                ? 'Locked: not moved on the photo'
                                : 'Lock it in place'
                        "
                    >
                        <button
                            type="button"
                            class="hover:text-foreground rounded p-1"
                            :class="
                                each.locked
                                    ? 'text-foreground'
                                    : 'text-muted-foreground'
                            "
                            :aria-label="
                                each.locked
                                    ? `Unlock ${each.name}`
                                    : `Lock ${each.name}`
                            "
                            data-test="layer-lock"
                            @click="change(each.id, { locked: !each.locked })"
                        >
                            <Lock v-if="each.locked" class="size-3.5" />
                            <LockOpen v-else class="size-3.5" />
                        </button>
                    </Tip>
                </li>
                <li
                    class="flex items-center gap-1.5 px-1.5 py-1"
                    :class="chosen === null && 'bg-primary/10'"
                >
                    <span class="w-[1.375rem]" />
                    <ImageIcon class="text-muted-foreground size-3.5" />
                    <!-- Chosen, what is done to part of it is done to the photo itself -->
                    <button
                        type="button"
                        class="min-w-0 flex-1 truncate py-1 text-left text-xs"
                        data-test="layer-photo"
                        @click="chosen = null"
                    >
                        {{ baseName }}
                    </button>
                    <Button
                        v-if="developable"
                        variant="ghost"
                        size="sm"
                        class="h-7 text-xs"
                        data-test="layer-develop"
                        @click="emit('develop')"
                    >
                        <SlidersHorizontal class="size-3.5" /> Develop
                    </Button>
                </li>
            </ul>
        </section>

        <!-- The chosen one -->
        <section
            v-if="layer"
            class="flex flex-col gap-3"
            data-test="layer-settings"
        >
            <div class="flex items-center gap-1">
                <h3 class="min-w-0 flex-1 truncate text-xs font-medium">
                    {{ layer.name }}
                </h3>
                <Tip text="Higher">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Higher"
                        :disabled="items[items.length - 1]?.id === layer.id"
                        data-test="layer-up"
                        @click="move(layer.id, 1)"
                    >
                        <ArrowUp />
                    </Button>
                </Tip>
                <Tip text="Lower">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Lower"
                        :disabled="items[0]?.id === layer.id"
                        data-test="layer-down"
                        @click="move(layer.id, -1)"
                    >
                        <ArrowDown />
                    </Button>
                </Tip>
                <Tip text="Copy it (Ctrl+J)">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Copy it"
                        :disabled="full"
                        data-test="layer-copy"
                        @click="duplicate(layer.id)"
                    >
                        <Copy />
                    </Button>
                </Tip>
                <Tip text="Take it away (Delete)">
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Take it away"
                        data-test="layer-remove"
                        @click="remove(layer.id)"
                    >
                        <Trash2 />
                    </Button>
                </Tip>
            </div>

            <label class="grid gap-1 text-xs">
                <span class="text-muted-foreground">See-through</span>
                <RangeField
                    :model-value="Math.round(layer.opacity * 100)"
                    label="Opacity"
                    :min="0"
                    :max="100"
                    :format="percent"
                    data-test="layer-opacity"
                    @update:model-value="
                        changeChosen({ opacity: $event / 100 }, false)
                    "
                    @change="emit('settle')"
                />
            </label>
            <label class="grid gap-1 text-xs">
                <span class="text-muted-foreground">Blend</span>
                <select
                    class="border-input bg-background h-8 rounded-md border px-2 text-xs"
                    :value="layer.blend"
                    data-test="layer-blend"
                    @change="
                        changeChosen({
                            blend: ($event.target as HTMLSelectElement)
                                .value as Blend,
                        })
                    "
                >
                    <option
                        v-for="blend in BLENDS"
                        :key="blend.id"
                        :value="blend.id"
                    >
                        {{ blend.label }}
                    </option>
                </select>
            </label>
            <div class="flex gap-1">
                <Button
                    variant="outline"
                    size="sm"
                    class="flex-1 text-xs"
                    data-test="layer-centre-across"
                    @click="centre(true)"
                >
                    <AlignCenterVertical class="size-3.5" /> Centre across
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    class="flex-1 text-xs"
                    data-test="layer-centre-down"
                    @click="centre(false)"
                >
                    <AlignCenterHorizontal class="size-3.5" /> Centre down
                </Button>
            </div>
            <!-- A picture over the whole photo (two photos blended), or inside it -->
            <div v-if="layer.kind === 'picture'" class="flex gap-1">
                <Button
                    variant="outline"
                    size="sm"
                    class="flex-1 text-xs"
                    data-test="layer-fill-photo"
                    @click="fitToPhoto(true)"
                >
                    <Maximize class="size-3.5" /> Fill the photo
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    class="flex-1 text-xs"
                    data-test="layer-fit-photo"
                    @click="fitToPhoto(false)"
                >
                    <Minimize class="size-3.5" /> Fit inside
                </Button>
            </div>

            <!-- Words -->
            <template v-if="text">
                <textarea
                    class="border-input bg-background min-h-16 rounded-md border px-2 py-1.5 text-sm"
                    :value="text.text"
                    aria-label="The words"
                    data-test="layer-text"
                    @input="
                        changeChosen(
                            {
                                text: ($event.target as HTMLTextAreaElement)
                                    .value,
                            },
                            false,
                        )
                    "
                    @change="emit('settle')"
                />
                <div class="flex items-center gap-1">
                    <select
                        class="border-input bg-background h-8 min-w-0 flex-1 rounded-md border px-2 text-xs"
                        :value="text.font"
                        aria-label="Font"
                        data-test="layer-font"
                        @change="
                            changeChosen({
                                font: ($event.target as HTMLSelectElement)
                                    .value,
                            })
                        "
                    >
                        <option
                            v-for="font in FONTS"
                            :key="font.id"
                            :value="font.id"
                        >
                            {{ font.label }}
                        </option>
                    </select>
                    <Input
                        type="number"
                        class="h-8 w-20 text-xs"
                        :model-value="text.size"
                        min="4"
                        max="2000"
                        aria-label="Size"
                        data-test="layer-size"
                        @change="
                            changeChosen({
                                size: Math.max(
                                    4,
                                    Number(
                                        ($event.target as HTMLInputElement)
                                            .value,
                                    ) || text.size,
                                ),
                            })
                        "
                    />
                    <ColourChip
                        :colour="text.colour"
                        label="Colour of the words"
                        side="left"
                        @pick="changeChosen({ colour: $event })"
                    />
                </div>
                <div class="flex flex-wrap items-center gap-1">
                    <Tip text="Bold">
                        <Button
                            :variant="text.bold ? 'secondary' : 'ghost'"
                            size="icon-sm"
                            aria-label="Bold"
                            :aria-pressed="text.bold"
                            data-test="layer-bold"
                            @click="changeChosen({ bold: !text.bold })"
                        >
                            <Bold />
                        </Button>
                    </Tip>
                    <Tip text="Italic">
                        <Button
                            :variant="text.italic ? 'secondary' : 'ghost'"
                            size="icon-sm"
                            aria-label="Italic"
                            :aria-pressed="text.italic"
                            data-test="layer-italic"
                            @click="changeChosen({ italic: !text.italic })"
                        >
                            <Italic />
                        </Button>
                    </Tip>
                    <span class="bg-border mx-1 h-5 w-px" />
                    <Tip
                        v-for="align in [
                            ['left', AlignLeft, 'Left'],
                            ['center', AlignCenter, 'Middle'],
                            ['right', AlignRight, 'Right'],
                        ] as const"
                        :key="align[0]"
                        :text="align[2]"
                    >
                        <Button
                            :variant="
                                text.align === align[0] ? 'secondary' : 'ghost'
                            "
                            size="icon-sm"
                            :aria-label="`Lines to the ${align[2].toLowerCase()}`"
                            @click="changeChosen({ align: align[0] })"
                        >
                            <component :is="align[1]" />
                        </Button>
                    </Tip>
                </div>
                <div class="flex flex-wrap items-center gap-3 text-xs">
                    <label class="flex items-center gap-1.5">
                        <input
                            type="checkbox"
                            :checked="text.shadow"
                            data-test="layer-shadow"
                            @change="changeChosen({ shadow: !text.shadow })"
                        />
                        Shadow
                    </label>
                    <label class="flex items-center gap-1.5">
                        <input
                            type="checkbox"
                            :checked="!!text.outline"
                            data-test="layer-outline"
                            @change="
                                changeChosen({
                                    outline: text.outline ? null : '#000000',
                                })
                            "
                        />
                        Outline
                    </label>
                    <ColourChip
                        v-if="text.outline"
                        :colour="text.outline"
                        label="Colour of the outline"
                        side="left"
                        @pick="changeChosen({ outline: $event })"
                    />
                </div>
                <div class="flex flex-wrap items-center gap-1">
                    <Tip text="Underline">
                        <Button
                            :variant="text.underline ? 'secondary' : 'ghost'"
                            size="icon-sm"
                            aria-label="Underline"
                            :aria-pressed="!!text.underline"
                            data-test="layer-underline"
                            @click="
                                changeChosen({ underline: !text.underline })
                            "
                        >
                            <Underline />
                        </Button>
                    </Tip>
                    <Tip text="Line through">
                        <Button
                            :variant="text.strike ? 'secondary' : 'ghost'"
                            size="icon-sm"
                            aria-label="Line through"
                            :aria-pressed="!!text.strike"
                            data-test="layer-strike"
                            @click="changeChosen({ strike: !text.strike })"
                        >
                            <Strikethrough />
                        </Button>
                    </Tip>
                    <span class="bg-border mx-1 h-5 w-px" />
                    <Button
                        v-for="how in [
                            ['upper', 'AA', 'All capitals'],
                            ['title', 'Aa', 'Each word begun with a capital'],
                            ['lower', 'aa', 'All small letters'],
                        ] as const"
                        :key="how[0]"
                        variant="ghost"
                        size="sm"
                        class="h-7 px-2 text-xs"
                        :title="how[2]"
                        :aria-label="how[2]"
                        :data-test="`layer-case-${how[0]}`"
                        @click="recase(how[0])"
                    >
                        {{ how[1] }}
                    </Button>
                    <label class="ml-auto flex items-center gap-1.5 text-xs">
                        <input
                            type="checkbox"
                            :checked="!!text.highlight"
                            data-test="layer-highlight"
                            @change="
                                changeChosen({
                                    highlight: text.highlight
                                        ? null
                                        : '#fde047',
                                })
                            "
                        />
                        Behind
                    </label>
                    <ColourChip
                        v-if="text.highlight"
                        :colour="text.highlight"
                        label="Colour behind the words"
                        side="left"
                        @pick="changeChosen({ highlight: $event })"
                    />
                </div>
                <label class="grid gap-1 text-xs">
                    <span class="text-muted-foreground">Between letters</span>
                    <RangeField
                        :model-value="text.spacing ?? 0"
                        label="Between letters"
                        :min="-100"
                        :max="800"
                        data-test="layer-spacing"
                        @update:model-value="
                            changeChosen({ spacing: $event }, false)
                        "
                        @change="emit('settle')"
                    />
                </label>
                <label class="grid gap-1 text-xs">
                    <span class="text-muted-foreground">Between lines</span>
                    <RangeField
                        :model-value="
                            Math.round((text.lineHeight ?? 1.1) * 100)
                        "
                        label="Between lines"
                        :min="60"
                        :max="300"
                        unit="%"
                        @update:model-value="
                            changeChosen({ lineHeight: $event / 100 }, false)
                        "
                        @change="emit('settle')"
                    />
                </label>
                <select
                    class="border-input bg-background h-8 rounded-md border px-2 text-xs"
                    aria-label="A ready-made style"
                    data-test="layer-text-style"
                    value=""
                    @change="
                        applyTextStyle(
                            ($event.target as HTMLSelectElement).value,
                        );
                        ($event.target as HTMLSelectElement).value = '';
                    "
                >
                    <option value="" disabled>A ready-made style…</option>
                    <option
                        v-for="each in TEXT_STYLES"
                        :key="each.id"
                        :value="each.id"
                    >
                        {{ each.label }}
                    </option>
                </select>
            </template>

            <!-- A shape -->
            <template v-if="shape">
                <div class="flex flex-wrap items-center gap-3 text-xs">
                    <template
                        v-if="shape.shape !== 'line' && shape.shape !== 'arrow'"
                    >
                        <label class="flex items-center gap-1.5">
                            <input
                                type="checkbox"
                                :checked="!!shape.fill"
                                data-test="layer-fill"
                                @change="
                                    changeChosen({
                                        fill: shape.fill ? null : '#7c3aed',
                                    })
                                "
                            />
                            Fill
                        </label>
                        <ColourChip
                            v-if="shape.fill"
                            :colour="shape.fill"
                            label="Fill colour"
                            side="left"
                            @pick="changeChosen({ fill: $event })"
                        />
                    </template>
                    <label class="flex items-center gap-1.5">
                        <input
                            type="checkbox"
                            :checked="!!shape.stroke"
                            data-test="layer-stroke"
                            @change="
                                changeChosen({
                                    stroke: shape.stroke ? null : '#ffffff',
                                })
                            "
                        />
                        Line
                    </label>
                    <ColourChip
                        v-if="shape.stroke"
                        :colour="shape.stroke"
                        label="Line colour"
                        side="left"
                        @pick="changeChosen({ stroke: $event })"
                    />
                </div>
                <label v-if="shape.stroke" class="grid gap-1 text-xs">
                    <span class="text-muted-foreground">Line thickness</span>
                    <RangeField
                        :model-value="shape.strokeWidth"
                        label="Line thickness"
                        :min="1"
                        :max="Math.max(40, Math.round(size.width / 20))"
                        unit=" px"
                        @update:model-value="
                            changeChosen({ strokeWidth: $event }, false)
                        "
                        @change="emit('settle')"
                    />
                </label>
                <label v-if="shape.shape === 'rect'" class="grid gap-1 text-xs">
                    <span class="text-muted-foreground">Rounded corners</span>
                    <RangeField
                        :model-value="shape.radius"
                        label="Rounded corners"
                        :min="0"
                        :max="
                            Math.round(Math.min(shape.width, shape.height) / 2)
                        "
                        unit=" px"
                        data-test="layer-radius"
                        @update:model-value="
                            changeChosen({ radius: $event }, false)
                        "
                        @change="emit('settle')"
                    />
                </label>
            </template>

            <FiltersEditor
                v-if="filterable"
                :filters="layer.filters"
                :on="layer.name"
                class="border-t pt-3"
                @update:filters="changeChosen({ filters: $event }, false)"
                @settle="emit('settle')"
            />
            <StyleEditor
                :style="layer.style"
                class="border-t pt-3"
                @update:style="changeChosen({ style: $event }, false)"
                @settle="emit('settle')"
            />
        </section>
        <template v-else>
            <p v-if="items.length" class="text-muted-foreground text-xs">
                Choose a layer, here or on the photo, to change it.
            </p>
            <p v-else class="text-muted-foreground text-xs">
                Nothing over the photo yet. Words, shapes and pictures go on top
                of it, each a layer of its own.
            </p>
            <FiltersEditor
                v-model:filters="photoFilters"
                :on="`the ${baseName.toLowerCase()}`"
                class="border-t pt-3"
                @settle="emit('settle')"
            />
        </template>

        <DriveFileDialog
            v-model:open="picking"
            kind="image"
            title="A picture to lay over the photo"
            description="From the Drive, newest first."
            @pick="pickedFromDrive"
        />
    </div>
</template>
