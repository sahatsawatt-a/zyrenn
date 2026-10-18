<script setup lang="ts">
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

// Slides about to be deleted that have notes of their own beside them: those
// go too, or stay on the board belonging to no slide.
const asking = defineModel<{ notes: number; slides: string[] } | null>({
    required: true,
});
const emit = defineEmits<{ delete: [withNotes: boolean] }>();

const answer = (withNotes: boolean) => {
    asking.value = null;
    emit('delete', withNotes);
};
</script>

<template>
    <Dialog
        :open="!!asking"
        @update:open="(open: boolean) => !open && (asking = null)"
    >
        <DialogContent class="sm:max-w-md" data-test="slide-notes-dialog">
            <DialogHeader>
                <DialogTitle>Delete its notes too?</DialogTitle>
                <DialogDescription v-if="asking">
                    {{
                        asking.slides.length === 1
                            ? `“${asking.slides[0]}”`
                            : `These ${asking.slides.length} slides`
                    }}
                    {{ asking.slides.length === 1 ? 'has' : 'have' }}
                    {{
                        asking.notes === 1 ? 'a note' : `${asking.notes} notes`
                    }}
                    belonging to
                    {{ asking.slides.length === 1 ? 'it' : 'them' }}. Kept, they
                    stay on the board, belonging to no slide.
                </DialogDescription>
            </DialogHeader>
            <DialogFooter class="gap-2">
                <Button
                    type="button"
                    variant="secondary"
                    @click="asking = null"
                >
                    Cancel
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    data-test="slide-notes-keep"
                    @click="answer(false)"
                >
                    Keep the notes
                </Button>
                <Button
                    type="button"
                    variant="destructive"
                    data-test="slide-notes-delete"
                    @click="answer(true)"
                >
                    Delete them too
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
