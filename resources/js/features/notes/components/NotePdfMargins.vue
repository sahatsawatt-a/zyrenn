<script setup lang="ts">
import { PanelTop } from '@lucide/vue';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { MARGIN_LONGEST, NO_MARGINS } from '@/features/notes/lib/pdfMargins';
import type { PdfMargins } from '@/features/notes/lib/pdfMargins';

// A note's own header and footer on its PDF, and its page numbers: folded
// behind one button, which says when something is set.
const margins = defineModel<PdfMargins>({ required: true });

const changed = computed(
    () =>
        margins.value.header.trim() !== '' ||
        margins.value.footer.trim() !== '' ||
        !margins.value.numbers,
);

const set = (patch: Partial<PdfMargins>) =>
    (margins.value = { ...margins.value, ...patch });
</script>

<template>
    <Popover>
        <PopoverTrigger as-child>
            <Button
                variant="ghost"
                size="sm"
                class="h-7 gap-1.5 px-2 text-xs"
                :class="changed ? 'text-foreground' : 'text-muted-foreground'"
                data-test="note-pdf-margins"
            >
                <PanelTop class="size-3.5" />
                Header and footer
                <span
                    v-if="changed"
                    class="bg-primary size-1.5 rounded-full"
                    aria-label="set"
                />
            </Button>
        </PopoverTrigger>
        <PopoverContent align="start" class="w-80 space-y-3">
            <div class="grid gap-1.5">
                <Label for="note-pdf-header">Header</Label>
                <Input
                    id="note-pdf-header"
                    :model-value="margins.header"
                    :maxlength="MARGIN_LONGEST"
                    placeholder="Nothing"
                    data-test="note-pdf-header"
                    @update:model-value="set({ header: String($event) })"
                />
            </div>
            <div class="grid gap-1.5">
                <Label for="note-pdf-footer">Footer</Label>
                <Input
                    id="note-pdf-footer"
                    :model-value="margins.footer"
                    :maxlength="MARGIN_LONGEST"
                    placeholder="Nothing"
                    data-test="note-pdf-footer"
                    @update:model-value="set({ footer: String($event) })"
                />
            </div>
            <p class="text-muted-foreground text-xs">
                <code class="text-foreground">{page}</code>,
                <code class="text-foreground">{pages}</code>,
                <code class="text-foreground">{title}</code> and
                <code class="text-foreground">{date}</code> are filled in on
                each page. Kept on the note for everyone who prints it.
            </p>
            <Label class="flex items-center gap-2 text-sm font-normal">
                <Switch
                    :model-value="margins.numbers"
                    data-test="note-pdf-numbers"
                    @update:model-value="set({ numbers: $event })"
                />
                Page numbers in the corner
            </Label>
            <Button
                v-if="changed"
                variant="ghost"
                size="sm"
                class="text-muted-foreground h-7 px-2 text-xs"
                @click="margins = { ...NO_MARGINS }"
            >
                As usual
            </Button>
        </PopoverContent>
    </Popover>
</template>
