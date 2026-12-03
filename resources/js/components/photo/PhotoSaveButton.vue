<script setup lang="ts">
import { Check, ChevronDown, LoaderCircle } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// Save, and beside it how: as a new picture beside the one opened, or in its
// place.

defineProps<{
    /** The picture is loaded. */
    ready: boolean;
    changed: boolean;
    saving: boolean;
    /** The Drive picture opened, which could be replaced; null for any other. */
    opened: string | null;
    /** Saving puts it in place of the one opened. */
    replacing: boolean;
    /** In a bar along the top. */
    small?: boolean;
}>();
/** Kept as a new picture, or in place of the one opened. */
const saveAs = defineModel<'new' | 'replace'>('saveAs', { required: true });
const emit = defineEmits<{ save: [] }>();
</script>

<template>
    <div class="flex">
        <Button
            class="flex-1 rounded-r-none"
            :size="small ? 'sm' : 'default'"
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
                    :size="small ? 'sm' : 'default'"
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
                        <span class="text-muted-foreground block text-xs"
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
                        <span class="text-muted-foreground block text-xs">{{
                            opened
                                ? 'Everywhere it is shown. The original is kept in your Drive.'
                                : 'Only a picture in your Drive can be replaced.'
                        }}</span>
                    </span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    </div>
</template>
