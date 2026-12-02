<script setup lang="ts">
import { Check, ChevronDown, LoaderCircle } from '@lucide/vue';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
} from '@/components/ui/select';
import type { PhotoEdit, Size } from '@/lib/photo';
import { outputSize, SAVE_SIZES, saveScale } from '@/lib/photo';
import PhotoExportFold from './PhotoExportFold.vue';

// How the edited photo is kept: the size to save it at, and Save -- as a new
// picture beside the one opened, or in its place -- with how the file is
// written folded away above them.

const props = defineProps<{
    image: HTMLImageElement | null;
    size: Size;
    mime: string | null;
    /** The picture is loaded. */
    ready: boolean;
    changed: boolean;
    saving: boolean;
    /** The Drive picture opened, which could be replaced; null for any other. */
    opened: string | null;
    /** Saving puts it in place of the one opened. */
    replacing: boolean;
    /** In an editor's side panel: one above another, and no Cancel -- the editor closes itself. */
    narrow?: boolean;
}>();
const edit = defineModel<PhotoEdit>('edit', { required: true });
/** Kept as a new picture, or in place of the one opened. */
const saveAs = defineModel<'new' | 'replace'>('saveAs', { required: true });
const emit = defineEmits<{ settle: []; save: []; cancel: [] }>();

/** The size to save at, as the select holds it. */
const saveSize = computed({
    get: () => String(edit.value.maxSide),
    set: (value: string) => {
        edit.value = { ...edit.value, maxSide: Number(value) };
        emit('settle');
    },
});

const sizeName = computed(
    () =>
        SAVE_SIZES.find((option) => option.value === edit.value.maxSide)
            ?.label ?? 'Exact size',
);

/** How large each size comes out, in pixels, for this picture as edited. */
const sizeLabel = (maxSide: number) => {
    const sized = { ...edit.value, maxSide };
    const out = outputSize(
        props.size,
        sized,
        saveScale(props.size, sized, props.mime),
    );

    return `${out.width} × ${out.height}`;
};
</script>

<template>
    <div class="flex min-w-0 flex-col gap-1">
        <PhotoExportFold
            v-model:edit="edit"
            :image="image"
            :size="size"
            :mime="mime"
            @settle="emit('settle')"
        />
        <div class="flex flex-wrap gap-2" :class="!narrow && 'sm:flex-nowrap'">
            <Select v-model="saveSize">
                <SelectTrigger
                    class="w-full"
                    :class="!narrow && 'sm:w-44'"
                    aria-label="Size to save at"
                    data-test="save-size"
                >
                    <!-- Its own words: the size follows the picture as it changes -->
                    <span class="truncate">
                        {{ sizeName }}
                        <span class="text-muted-foreground">{{
                            sizeLabel(edit.maxSide)
                        }}</span>
                    </span>
                </SelectTrigger>
                <SelectContent>
                    <SelectItem
                        v-for="option in SAVE_SIZES"
                        :key="option.value"
                        :value="String(option.value)"
                        :data-test="`save-size-${option.value}`"
                    >
                        {{ option.label }}
                        <span class="text-muted-foreground text-xs">
                            {{ sizeLabel(option.value) }}
                        </span>
                    </SelectItem>
                </SelectContent>
            </Select>
            <Button
                v-if="!narrow"
                variant="outline"
                class="flex-1 sm:flex-none"
                @click="emit('cancel')"
                >Cancel</Button
            >
            <!-- Save, and beside it how: as a new picture, or in this one's place -->
            <div class="flex flex-1" :class="!narrow && 'sm:flex-none'">
                <Button
                    class="flex-1 rounded-r-none"
                    :class="!narrow && 'sm:flex-none'"
                    :disabled="!ready || !changed || saving"
                    data-test="photo-save"
                    @click="emit('save')"
                >
                    <LoaderCircle v-if="saving" class="size-4 animate-spin" />
                    {{ replacing ? 'Replace' : 'Save as new' }}
                </Button>
                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            class="border-primary-foreground/20 rounded-l-none border-l px-2"
                            :disabled="!ready || saving"
                            aria-label="How to save it"
                            data-test="photo-save-as"
                        >
                            <ChevronDown class="size-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" class="w-64">
                        <DropdownMenuItem
                            class="items-start gap-2"
                            data-test="photo-save-new"
                            @select="saveAs = 'new'"
                        >
                            <Check
                                class="mt-0.5 size-4"
                                :class="replacing && 'invisible'"
                            />
                            <span>
                                <span class="block">Save as a new picture</span>
                                <span
                                    class="text-muted-foreground block text-xs"
                                    >Beside this one, which stays as it is</span
                                >
                            </span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            class="items-start gap-2"
                            :disabled="!opened"
                            data-test="photo-save-replace"
                            @select="saveAs = 'replace'"
                        >
                            <Check
                                class="mt-0.5 size-4"
                                :class="!replacing && 'invisible'"
                            />
                            <span>
                                <span class="block">Replace this picture</span>
                                <span
                                    class="text-muted-foreground block text-xs"
                                    >{{
                                        opened
                                            ? 'Everywhere it is shown. The original is kept in your Drive.'
                                            : 'Only a picture in your Drive can be replaced.'
                                    }}</span
                                >
                            </span>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </div>
    </div>
</template>
