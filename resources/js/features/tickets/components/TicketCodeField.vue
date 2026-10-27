<script setup lang="ts">
import {
    GitBranch,
    GitCommitHorizontal,
    GitPullRequest,
    Pencil,
    Tag,
} from '@lucide/vue';
import { computed, ref } from 'vue';
import InputError from '@/components/common/InputError.vue';
import { Button } from '@/components/ui/button';
import type { Ticket, TicketCode } from '@/features/tickets/tickets';

// The code a ticket is about, among its facts: the commits (pull requests,
// branches, tags) it was found in and fixed in, each a link to it on
// GitHub, and changed by pasting them in -- an id, owner/repo@sha or the
// page's address, one a line.

const props = defineProps<{
    ticket: Ticket;
    canChange: boolean;
    saving: boolean;
    errors: Record<string, string>;
}>();

const emit = defineEmits<{
    save: [
        changes: { found_in: string[]; fixed_in: string[] },
        done: () => void,
    ];
}>();

const ROLES = [
    { role: 'found', label: 'Found in' },
    { role: 'fixed', label: 'Fixed in' },
] as const;

const ICONS = {
    commit: GitCommitHorizontal,
    pull: GitPullRequest,
    branch: GitBranch,
    tag: Tag,
};

const of = (role: TicketCode['role']) =>
    (props.ticket.code ?? []).filter((one) => one.role === role);

const any = computed(() => (props.ticket.code ?? []).length > 0);

// ------------------------------------------------------------------ Editing
const editing = ref(false);
const draft = ref({ found: '', fixed: '' });

// Each as it would be written back: its address where it has one
const written = (role: TicketCode['role']) =>
    of(role)
        .map((one) => one.url ?? one.value)
        .join('\n');

const edit = () => {
    draft.value = { found: written('found'), fixed: written('fixed') };
    editing.value = true;
};

const lines = (text: string) =>
    text
        .split(/[\s,]+/)
        .map((one) => one.trim())
        .filter(Boolean);

const keep = () =>
    emit(
        'save',
        {
            found_in: lines(draft.value.found),
            fixed_in: lines(draft.value.fixed),
        },
        () => (editing.value = false),
    );
</script>

<template>
    <div class="ticket-code" data-test="ticket-code">
        <dt>
            Code
            <button
                v-if="canChange && !editing"
                type="button"
                class="ticket-code-edit"
                data-test="ticket-code-edit"
                @click="edit"
            >
                <Pencil class="size-3" /> {{ any ? 'Edit' : 'Add' }}
            </button>
        </dt>
        <dd v-if="editing" class="grid gap-2">
            <label v-for="one in ROLES" :key="one.role" class="grid gap-1">
                <span class="text-muted-foreground text-xs">{{
                    one.label
                }}</span>
                <textarea
                    v-model="draft[one.role]"
                    rows="2"
                    :placeholder="'Commit id, owner/repo@sha or a GitHub address — one a line'"
                    class="bg-background dark:bg-input/30 border-input w-full rounded-md border px-2.5 py-1.5 font-mono text-xs"
                    :data-test="`ticket-${one.role}-in`"
                    @keydown.esc.stop.prevent="editing = false"
                />
                <InputError :message="errors[`${one.role}_in`]" />
            </label>
            <div class="flex justify-end gap-2">
                <Button variant="ghost" size="sm" @click="editing = false"
                    >Cancel</Button
                >
                <Button
                    size="sm"
                    :disabled="saving"
                    data-test="ticket-code-done"
                    @click="keep"
                    >Done</Button
                >
            </div>
        </dd>
        <dd v-else-if="any" class="grid gap-1.5">
            <div
                v-for="one in ROLES.filter((r) => of(r.role).length)"
                :key="one.role"
                class="flex flex-wrap items-center gap-1"
                :data-test="`ticket-${one.role}`"
            >
                <span class="text-muted-foreground w-14 shrink-0 text-xs">{{
                    one.label
                }}</span>
                <component
                    :is="link.url ? 'a' : 'span'"
                    v-for="link in of(one.role)"
                    :key="`${link.kind}:${link.repo}:${link.value}`"
                    :href="link.url ?? undefined"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="ticket-code-ref"
                    :class="{ 'is-link': link.url }"
                    :title="
                        link.repo ? `${link.repo} · ${link.value}` : link.value
                    "
                    data-test="ticket-code-ref"
                >
                    <component :is="ICONS[link.kind]" class="size-3 shrink-0" />
                    {{ link.short }}
                </component>
            </div>
        </dd>
        <dd v-else class="text-muted-foreground text-sm">—</dd>
    </div>
</template>

<style scoped>
.ticket-code {
    display: grid;
    gap: 0.25rem;
}

.ticket-code dt {
    display: flex;
    align-items: center;
    color: var(--muted-foreground);
    font-size: 0.75rem;
    font-weight: 500;
}

.ticket-code-edit {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    margin-left: auto;
    color: var(--primary);
    font-size: 0.75rem;
    font-weight: 500;
}

.ticket-code-ref {
    display: inline-flex;
    max-width: 100%;
    align-items: center;
    gap: 0.25rem;
    padding: 0.0625rem 0.375rem;
    border: 1px solid var(--border);
    border-radius: 0.375rem;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.75rem;
    overflow-wrap: anywhere;
}

.ticket-code-ref.is-link {
    color: var(--primary);
}

.ticket-code-ref.is-link:hover {
    background: var(--muted);
}
</style>
