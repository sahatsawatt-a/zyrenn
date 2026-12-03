<script setup lang="ts">
import { Image as ImageIcon, Plus, Shapes, Type, Upload } from '@lucide/vue';
import { nextTick, ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import DriveFileDialog from '@/features/chat/components/DriveFileDialog.vue';
import { IMAGE_MIMES } from '@/lib/drive';
import type { DriveFile } from '@/lib/drive';
import { SHAPES } from '@/lib/graphic/layers';
import type { Layer, Layers, ShapeKind } from '@/lib/graphic/layers';
import { useLayerItems } from './useLayerItems';

// Something laid over the picture: words, a shape, a picture from the Drive
// or the computer -- as four buttons, or (`brief`) one button's menu. The
// editor's own menus and tools add by what it gives out.

const props = defineProps<{
    /** The size layers are placed in: the developed photo's. */
    size: Layers['size'];
    /** One button with a menu, for above a list. */
    brief?: boolean;
    /** Done before anything is added: the layers brought out, the size known. */
    ready?: () => unknown;
}>();
const items = defineModel<Layer[]>('items', { required: true });
const chosen = defineModel<string | null>('chosen', { default: null });
const emit = defineEmits<{ settle: [] }>();

const layers = useLayerItems({
    items,
    chosen,
    size: () => props.size,
    settle: () => emit('settle'),
});
const { full, uploading } = layers;

/** What it waits for first, and the size it is then given. */
const first = async () => {
    await props.ready?.();
    await nextTick();
};
const addText = async () => {
    await first();
    layers.addText();
};
const addShape = async (kind: ShapeKind) => {
    await first();
    layers.addShape(kind);
};
const upload = async (file: File) => {
    await first();
    await layers.upload(file);
};

const picking = ref(false);
const pickedFromDrive = async (file: DriveFile) => {
    await first();
    layers.addFromDrive(file);
};
const pickFromDrive = () => {
    picking.value = true;
};

const fileInput = ref<HTMLInputElement>();
const pickUpload = () => fileInput.value?.click();
const uploaded = (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (file) {
        void upload(file);
    }
};

defineExpose({ upload, addText, addShape, pickFromDrive, pickUpload });
</script>

<template>
    <div>
        <Tip v-if="brief" text="Add a layer"
            ><span class="inline-flex shrink-0"
                ><DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Add a layer"
                            :disabled="full || uploading"
                            data-test="layer-add"
                        >
                            <Plus />
                        </Button>
                    </DropdownMenuTrigger>

                    <DropdownMenuContent align="end">
                        <DropdownMenuItem
                            data-test="layer-menu-text"
                            @select="addText"
                        >
                            <Type /> Words
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            data-test="layer-menu-drive"
                            @select="pickFromDrive"
                        >
                            <ImageIcon /> A picture from the Drive…
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            data-test="layer-menu-upload"
                            @select="pickUpload"
                        >
                            <Upload /> Upload a picture…
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            v-for="each in SHAPES"
                            :key="each.id"
                            :data-test="`layer-menu-shape-${each.id}`"
                            @select="addShape(each.id)"
                        >
                            <Shapes /> {{ each.label }}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu></span
            ></Tip
        >
        <template v-else>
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
                    @click="pickFromDrive"
                >
                    <ImageIcon class="size-4" /> Drive
                </button>
                <button
                    type="button"
                    class="hover:bg-accent flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-xs disabled:opacity-50"
                    :disabled="full || uploading"
                    data-test="layer-add-upload"
                    @click="pickUpload"
                >
                    <Upload class="size-4" />
                    {{ uploading ? 'Adding…' : 'Upload' }}
                </button>
            </div>
            <p class="text-muted-foreground mt-1.5 text-xs">
                Or paste a picture (Ctrl+V). Double-click words on the photo to
                type in them.
            </p>
        </template>
        <input
            ref="fileInput"
            type="file"
            :accept="IMAGE_MIMES.join(',')"
            class="hidden"
            data-test="layer-upload-input"
            @change="uploaded"
        />
        <DriveFileDialog
            v-model:open="picking"
            kind="image"
            title="A picture to lay over the photo"
            description="From the Drive, newest first."
            @pick="pickedFromDrive"
        />
    </div>
</template>
