<script setup lang="ts">
import { Pencil } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import TiptapEditor from '@/features/notes/components/TiptapEditorLater';
import type { SaveTicket } from '@/features/tickets/composables/useTicketSave';
import type { Ticket } from '@/features/tickets/tickets';

// What goes wrong in a bug, or what a feature should do: drawn as the note
// editor draws it, and written as Markdown when it is changed.

const props = defineProps<{
    ticket: Ticket;
    canChange: boolean;
    saving: boolean;
    // The description as a document, and a count that is new with each
    doc: Record<string, unknown> | null;
    docs: number;
}>();

const emit = defineEmits<{ save: Parameters<SaveTicket> }>();

const editingBody = ref(false);
const body = ref('');

const plainBody = computed(() =>
    props.ticket.body
        .replace(/(\*\*|__|`)/g, '')
        .replace(/^\s*[-*]\s+/gm, '• ')
        .replace(/^#+\s*/gm, ''),
);

const editBody = () => {
    if (props.canChange) {
        body.value = props.ticket.body;
        editingBody.value = true;
    }
};

const keepBody = () =>
    emit(
        'save',
        { body: body.value },
        'Saved',
        () => (editingBody.value = false),
    );

// A fresh description each time it opens on another ticket
watch(
    () => props.ticket.ref_id,
    () => (editingBody.value = false),
);
</script>

<template>
    <section>
        <h3 class="ticket-h">
            {{
                ticket.type === 'bug' ? 'What goes wrong' : 'What it should do'
            }}
            <button
                v-if="canChange && !editingBody"
                type="button"
                class="ticket-act"
                data-test="ticket-body-edit"
                @click="editBody"
            >
                <Pencil class="size-3" /> Edit
            </button>
        </h3>
        <div v-if="editingBody" class="grid gap-2">
            <textarea
                v-model="body"
                rows="8"
                maxlength="20000"
                aria-label="Description"
                class="bg-background dark:bg-input/30 border-input w-full rounded-md border px-3 py-2.5 text-sm leading-relaxed"
                data-test="ticket-body"
                @keydown.esc.stop.prevent="editingBody = false"
            />
            <div class="flex items-center gap-2">
                <span class="text-muted-foreground mr-auto text-xs"
                    >Markdown: **bold**, - lists</span
                >
                <Button variant="ghost" size="sm" @click="editingBody = false"
                    >Cancel</Button
                >
                <Button
                    size="sm"
                    :disabled="saving"
                    data-test="ticket-body-done"
                    @click="keepBody"
                    >Done</Button
                >
            </div>
        </div>
        <div
            v-else-if="ticket.body.trim()"
            class="ticket-prose"
            :class="{ 'cursor-text': canChange }"
            data-test="ticket-body-view"
            @click="editBody"
        >
            <TiptapEditor
                v-if="doc"
                :key="docs"
                :content="doc"
                :editable="false"
                wide
                class="fits-words"
            />
            <!-- Until the drawn words come: the words, without their marks -->
            <p v-else class="text-sm whitespace-pre-line">
                {{ plainBody }}
            </p>
        </div>
        <p v-else class="text-muted-foreground text-sm">Nothing written yet.</p>
    </section>
</template>

<style scoped>
.ticket-prose {
    margin: -0.375rem;
    padding: 0.375rem;
    border-radius: var(--radius-md);
}

.ticket-prose.cursor-text:hover {
    background: color-mix(in oklab, var(--muted) 55%, transparent);
}
</style>
