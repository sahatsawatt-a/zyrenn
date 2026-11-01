<script setup lang="ts">
import { Check, ChevronDown, LoaderCircle } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { SaveAs } from './useMediaSave';

// The video editor's Save, and beside it how: as a copy, or in this one's
// place.

defineProps<{
    /** There is an edit to save. */
    ready: boolean;
    changed: boolean;
    saving: boolean;
}>();
const saveAs = defineModel<SaveAs>('saveAs', { required: true });
defineEmits<{ save: [] }>();
</script>

<template>
    <div class="flex flex-1 sm:flex-none">
        <Button
            class="flex-1 rounded-r-none sm:flex-none"
            :disabled="!ready || !changed || saving"
            data-test="video-save"
            @click="$emit('save')"
        >
            <LoaderCircle v-if="saving" class="size-4 animate-spin" />
            {{ saveAs === 'replace' ? 'Replace' : 'Save as new' }}
        </Button>
        <DropdownMenu>
            <DropdownMenuTrigger as-child>
                <Button
                    class="border-primary-foreground/20 rounded-l-none border-l px-2"
                    :disabled="!ready || saving"
                    aria-label="How to save it"
                    data-test="video-save-as"
                >
                    <ChevronDown class="size-4" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-64">
                <DropdownMenuItem
                    class="items-start gap-2"
                    data-test="video-save-copy"
                    @select="saveAs = 'copy'"
                >
                    <Check
                        class="mt-0.5 size-4"
                        :class="saveAs === 'replace' && 'invisible'"
                    />
                    <span>
                        <span class="block">Save as new</span>
                        <span class="text-muted-foreground block text-xs"
                            >Beside this one, which stays as it is</span
                        >
                    </span>
                </DropdownMenuItem>
                <DropdownMenuItem
                    class="items-start gap-2"
                    data-test="video-save-replace"
                    @select="saveAs = 'replace'"
                >
                    <Check
                        class="mt-0.5 size-4"
                        :class="saveAs !== 'replace' && 'invisible'"
                    />
                    <span>
                        <span class="block">Replace this one</span>
                        <span class="text-muted-foreground block text-xs"
                            >Everywhere it is shown. The original is kept in
                            your Drive.</span
                        >
                    </span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    </div>
</template>
