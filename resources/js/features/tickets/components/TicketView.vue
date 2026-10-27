<script setup lang="ts">
import { Link, router, usePage } from '@inertiajs/vue3';
import {
    ArrowLeftRight,
    ChevronsUp,
    Ellipsis,
    ImagePlus,
    Link2,
    MessagesSquare,
    Pencil,
    Play,
    Trash2,
    Video,
    X,
} from '@lucide/vue';
import { useMediaQuery } from '@vueuse/core';
import { computed, nextTick, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import InputError from '@/components/common/InputError.vue';
import PickOrAdd from '@/components/common/PickOrAdd.vue';
import Tip from '@/components/common/Tip.vue';
import MediaPickerDialog from '@/components/media/MediaPickerDialog.vue';
import type { PickedMedia } from '@/components/media/MediaPickerDialog.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { getInitials } from '@/composables/useInitials';
import { useMediaViewer } from '@/composables/useMediaViewer';
import { ask } from '@/features/browser/http';
import TiptapEditor from '@/features/notes/components/TiptapEditor.vue';
import {
    PRIORITIES,
    REASONS,
    STATUSES,
    TYPES,
    draftOf,
    isVideo,
    saysRepro,
    statusOf,
} from '@/features/tickets/tickets';
import type {
    Ticket,
    TicketDraft,
    TicketPerson,
    TicketStatus,
    TicketSuite,
} from '@/features/tickets/tickets';
import type { MediaKind } from '@/lib/drive';
import { formatRelativeTime } from '@/lib/utils';
import type { JSONContent } from '@tiptap/vue-3';
import UpdateCard from '@/features/chat/components/UpdateCard.vue';
import { show as showChat } from '@/routes/chats';
import { activity as activityRoute, update } from '@/routes/projects/tickets';
import TicketCheckCard from './TicketCheckCard.vue';
import TicketCodeField from './TicketCodeField.vue';
import TicketPick from './TicketPick.vue';
import TicketRepro from './TicketRepro.vue';

// A ticket, to read first and change in place: what it is and where it
// stands at the top; what goes wrong (or what is needed), how to make it
// happen again, its pictures and what has happened to it; and beside them
// the facts that change in one click and keep themselves, its browser check
// and its chat. Nothing waits for a Save. On a phone, one column: the facts
// as chips that open a sheet, and Discuss and Run along the foot.
const open = defineModel<boolean>('open', { required: true });

const props = defineProps<{
    ticket: Ticket;
    people: TicketPerson[];
    units: string[];
    suites: TicketSuite[];
    canChange: boolean;
}>();

const emit = defineEmits<{ remove: []; discuss: [] }>();

const page = usePage();
const phone = useMediaQuery('(max-width: 640px)');
const kind = computed(() => TYPES[props.ticket.type]);
const status = computed(() => statusOf(props.ticket.status));

// ------------------------------------------------------------------ Saving
// Each change is sent as it is made, alone, and says so
const errors = ref<Record<string, string>>({});
const saving = ref(false);

const save = (
    changes: Partial<TicketDraft>,
    said: string,
    after?: () => void,
) => {
    errors.value = {};
    router.patch(
        update([page.props.project!.ref_id, props.ticket.ref_id]).url,
        changes,
        {
            preserveScroll: true,
            preserveState: true,
            onStart: () => (saving.value = true),
            onFinish: () => (saving.value = false),
            onSuccess: () => {
                toast.success(said);
                after?.();
            },
            onError: (problems) => {
                errors.value = problems;
                toast.error(Object.values(problems)[0] ?? 'It was not saved.');
            },
        },
    );
};

// ------------------------------------------------------------------- Title
const editingTitle = ref(false);
const title = ref('');
const titleInput = ref<HTMLInputElement | null>(null);

const editTitle = async () => {
    if (!props.canChange) {
        return;
    }

    title.value = props.ticket.title;
    editingTitle.value = true;
    await nextTick();
    titleInput.value?.focus();
    titleInput.value?.select();
};

const keepTitle = () => {
    const now = title.value.trim();
    editingTitle.value = false;

    if (now && now !== props.ticket.title) {
        save({ title: now }, 'Title changed');
    }
};

// ------------------------------------------------------------------ Status
// On hold or won't do is asked why, right here
const asking = ref<TicketStatus | null>(null);
const reason = ref('');
const reasonMissing = ref('');

const setStatus = (value: TicketStatus) => {
    // Back to the status it has: nothing to keep, and no question left open
    if (value === props.ticket.status && !REASONS[value]) {
        asking.value = null;

        return;
    }

    if (REASONS[value]) {
        asking.value = value;
        reason.value =
            value === props.ticket.status ? (props.ticket.reason ?? '') : '';
        reasonMissing.value = '';

        return;
    }

    asking.value = null;
    save({ status: value }, `Now ${statusOf(value).label.toLowerCase()}`);
};

const keepReason = () => {
    const why = reason.value.trim();

    if (!why || !asking.value) {
        reasonMissing.value =
            asking.value === 'on_hold'
                ? 'Say what it is waiting on.'
                : 'Say why it will not be done.';

        return;
    }

    const to = asking.value;
    save(
        { status: to, reason: why },
        `Now ${statusOf(to).label.toLowerCase()}`,
        () => (asking.value = null),
    );
};

// ------------------------------------------------------------------- Facts
const NOBODY = 'nobody';

const assignees = computed(() => [
    { value: NOBODY, label: 'Nobody yet' },
    ...props.people.map((person) => ({
        value: String(person.id),
        label: person.name,
    })),
]);

const setPriority = (value: string) =>
    value !== props.ticket.priority &&
    save(
        { priority: value as TicketDraft['priority'] },
        `Priority: ${PRIORITIES.find((one) => one.value === value)?.label}`,
    );

const setAssignee = (value: string) => {
    const to = value === NOBODY ? null : Number(value);

    if (to !== (props.ticket.assigned_to?.id ?? null)) {
        save(
            { assigned_to: to },
            to === null
                ? 'Given to nobody'
                : `Given to ${props.people.find((one) => one.id === to)?.name}`,
        );
    }
};

const setPart = (value: string) =>
    value.trim() !== props.ticket.unit &&
    save(
        { unit: value.trim() },
        value.trim() ? `Part: ${value.trim()}` : 'No part',
    );

// On a phone the facts open a sheet of their choices
const sheet = ref<'status' | 'priority' | 'owner' | 'part' | null>(null);

const SHEET_TITLES = {
    status: 'Status',
    priority: 'Priority',
    owner: 'Given to',
    part: 'Part',
} as const;

const choose = (value: string) => {
    const which = sheet.value;
    sheet.value = null;

    if (which === 'status') {
        setStatus(value as TicketStatus);
    } else if (which === 'priority') {
        setPriority(value);
    } else if (which === 'owner') {
        setAssignee(value);
    } else if (which === 'part') {
        setPart(value);
    }
};

const sheetOptions = computed(() => {
    switch (sheet.value) {
        case 'status':
            return STATUSES.map((one) => ({
                value: one.value,
                label: one.label,
                on: one.value === props.ticket.status,
            }));
        case 'priority':
            return PRIORITIES.map((one) => ({
                value: one.value,
                label: one.label,
                on: one.value === props.ticket.priority,
            }));
        case 'owner':
            return assignees.value.map((one) => ({
                ...one,
                on:
                    one.value ===
                    String(props.ticket.assigned_to?.id ?? NOBODY),
            }));
        case 'part':
            return [
                { value: '', label: 'No part', on: !props.ticket.unit },
                ...props.units.map((one) => ({
                    value: one,
                    label: one,
                    on: one === props.ticket.unit,
                })),
            ];
        default:
            return [];
    }
});

// ------------------------------------------------------------- Description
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
    save({ body: body.value }, 'Saved', () => (editingBody.value = false));

// ------------------------------------------------------------ How it happens
const editingRepro = ref(false);
const reproDraft = ref<TicketDraft['repro']>({
    steps: [],
    expected: '',
    happens: '',
});
const checkDraft = ref<TicketDraft['check']>(null);

const editRepro = () => {
    const draft = draftOf(props.ticket);
    reproDraft.value = draft.repro;
    checkDraft.value = draft.check;
    editingRepro.value = true;
};

const keepRepro = () =>
    save(
        { repro: reproDraft.value, check: checkDraft.value },
        'Saved',
        () => (editingRepro.value = false),
    );

const steps = computed(() =>
    (props.ticket.repro?.steps ?? []).filter((step) => step.trim()),
);

// ------------------------------------------------------- Pictures and videos
const viewer = useMediaViewer();
const picking = ref(false);
const pickKind = ref<MediaKind>('image');

const showMedia = (index: number) =>
    viewer.open(
        props.ticket.pictures.map((one, at) =>
            isVideo(one)
                ? { type: 'video' as const, src: one.src, title: one.name }
                : {
                      type: 'image' as const,
                      src: one.src,
                      alt: one.name,
                      // Edited, the picture takes the old one's place
                      ...(props.canChange
                          ? {
                                edit: ({ src }: { src: string }) =>
                                    save(
                                        {
                                            pictures: props.ticket.pictures.map(
                                                (picture, each) =>
                                                    each === at
                                                        ? { ...picture, src }
                                                        : picture,
                                            ),
                                        },
                                        'Picture edited',
                                    ),
                            }
                          : {}),
                  },
        ),
        index,
    );

const addMedia = (picked: PickedMedia[]) =>
    save(
        {
            pictures: [
                ...props.ticket.pictures,
                ...picked.map(({ src, name, kind }) => ({ src, name, kind })),
            ].slice(0, 12),
        },
        picked.length === 1 ? 'Added' : `${picked.length} added`,
    );

const takeOff = (index: number) =>
    save(
        { pictures: props.ticket.pictures.filter((_, at) => at !== index) },
        'Taken off',
    );

// ---------------------------------------------------------------- Activity
type Line = {
    kind: string;
    who: string | null;
    text: string;
    at: string | null;
};

const lines = ref<Line[]>([]);
const requests = ref<{ code: string; said: string; url: string }[]>([]);
const messages = ref(0);
// The latest thing said in its discussion, where updates on it go
const latest = ref<(Line & { doc: JSONContent | null }) | null>(null);
const doc = ref<Record<string, unknown> | null>(null);
// The editor takes what it shows once: a new description is a new editor
const docs = ref(0);

// Read when it opens, and again whenever it changes
const readMore = async () => {
    const more = await ask<{
        activity: Line[];
        requests: { code: string; said: string; url: string }[];
        messages: number;
        latest: (Line & { doc: JSONContent | null }) | null;
        doc: Record<string, unknown>;
    }>(activityRoute([page.props.project!.ref_id, props.ticket.ref_id])).catch(
        () => null,
    );

    if (more) {
        lines.value = more.activity;
        requests.value = more.requests;
        messages.value = more.messages;
        latest.value = more.latest;
        doc.value = more.doc;
        docs.value++;
    }
};

watch(
    () => [open.value, props.ticket.ref_id, props.ticket.updated_at],
    () => {
        if (open.value) {
            void readMore();
        }
    },
    { immediate: true },
);

// A fresh page each time it opens on another ticket
watch(
    () => props.ticket.ref_id,
    () => {
        editingTitle.value = false;
        editingBody.value = false;
        editingRepro.value = false;
        asking.value = null;
        doc.value = null;
    },
);

// ------------------------------------------------------------------- Other
const turn = () => {
    const to = props.ticket.type === 'bug' ? 'feature' : 'bug';

    save({ type: to }, `Now a ${TYPES[to].label.toLowerCase()}`);
};

const copyLink = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('ticket', String(props.ticket.number));

    try {
        await navigator.clipboard.writeText(url.toString());
        toast.success('Link copied');
    } catch {
        toast.error('The link could not be copied.');
    }
};

const check = ref<InstanceType<typeof TicketCheckCard> | null>(null);
const phoneCheck = ref<InstanceType<typeof TicketCheckCard> | null>(null);
const hasCheck = computed(
    () => !!props.ticket.check && !props.ticket.check.gone,
);
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-full max-sm:rounded-none max-sm:border-0 sm:max-w-[960px]"
            :show-close-button="false"
            data-test="ticket-view"
            @open-auto-focus.prevent
        >
            <!-- ------------------------------------------------------ Head -->
            <header class="border-b px-5 pt-4 pb-3 sm:px-6">
                <div class="flex items-start gap-2.5">
                    <component
                        :is="kind.icon"
                        class="mt-1 size-5 shrink-0"
                        :class="kind.tone"
                        :aria-label="kind.label"
                    />
                    <input
                        v-if="editingTitle"
                        ref="titleInput"
                        v-model="title"
                        maxlength="200"
                        aria-label="Title"
                        class="border-input bg-background min-w-0 flex-1 rounded-md border px-2 py-1 text-lg font-semibold"
                        data-test="ticket-title-input"
                        @keydown.enter.prevent="keepTitle"
                        @keydown.esc.stop.prevent="editingTitle = false"
                        @blur="keepTitle"
                    />
                    <DialogTitle
                        v-else
                        as="h2"
                        class="min-w-0 flex-1 text-lg leading-snug font-semibold break-words"
                        :class="{
                            'hover:bg-muted/60 -mx-1 cursor-text rounded px-1':
                                canChange,
                        }"
                        :tabindex="canChange ? 0 : -1"
                        data-test="ticket-title"
                        @click="editTitle"
                        @keydown.enter.prevent="editTitle"
                    >
                        <span
                            class="text-muted-foreground font-normal tabular-nums"
                            >#{{ ticket.number }}</span
                        >
                        {{ ticket.title }}
                    </DialogTitle>
                    <DialogDescription class="sr-only">
                        A {{ kind.label.toLowerCase() }}, {{ status.label }}
                    </DialogDescription>

                    <Tip text="More">
                        <span class="inline-flex">
                            <DropdownMenu>
                                <DropdownMenuTrigger as-child>
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="More"
                                        data-test="ticket-more"
                                    >
                                        <Ellipsis />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem
                                        v-if="canChange"
                                        data-test="ticket-turn"
                                        @select="turn"
                                    >
                                        <ArrowLeftRight />
                                        Turn into a
                                        {{
                                            ticket.type === 'bug'
                                                ? 'feature'
                                                : 'bug'
                                        }}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        data-test="ticket-copy-link"
                                        @select="copyLink"
                                    >
                                        <Link2 /> Copy link
                                    </DropdownMenuItem>
                                    <template v-if="canChange">
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                            variant="destructive"
                                            data-test="ticket-delete"
                                            @select="emit('remove')"
                                        >
                                            <Trash2 /> Delete ticket…
                                        </DropdownMenuItem>
                                    </template>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </span>
                    </Tip>
                    <Tip text="Close">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Close"
                            data-test="ticket-close"
                            @click="open = false"
                        >
                            <X />
                        </Button>
                    </Tip>
                </div>

                <!-- Where it stands: one click to change each -->
                <div class="mt-2 flex flex-wrap items-center gap-1.5 pl-7.5">
                    <template v-if="phone">
                        <button
                            type="button"
                            class="ticket-chip"
                            :disabled="!canChange"
                            data-test="ticket-status-chip"
                            @click="sheet = 'status'"
                        >
                            <component
                                :is="status.icon"
                                class="size-3.5"
                                :class="status.tone"
                            />
                            {{ status.label }}
                        </button>
                    </template>
                    <span v-else class="inline-flex">
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                as-child
                                :disabled="!canChange"
                            >
                                <button
                                    type="button"
                                    class="ticket-chip"
                                    data-test="ticket-status-chip"
                                >
                                    <component
                                        :is="status.icon"
                                        class="size-3.5"
                                        :class="status.tone"
                                    />
                                    {{ status.label }}
                                </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                                <DropdownMenuItem
                                    v-for="one in STATUSES"
                                    :key="one.value"
                                    :data-status="one.value"
                                    @select="setStatus(one.value)"
                                >
                                    <component
                                        :is="one.icon"
                                        :class="one.tone"
                                    />
                                    {{ one.label }}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </span>
                    <button
                        type="button"
                        class="ticket-chip"
                        :class="{
                            'text-rose-600 dark:text-rose-400':
                                ticket.priority === 'high',
                        }"
                        :disabled="!canChange"
                        data-test="ticket-priority-chip"
                        @click="phone ? (sheet = 'priority') : undefined"
                    >
                        <ChevronsUp
                            v-if="ticket.priority === 'high'"
                            class="size-3.5"
                        />
                        {{
                            PRIORITIES.find(
                                (one) => one.value === ticket.priority,
                            )?.label
                        }}
                    </button>
                    <button
                        v-if="ticket.unit || phone"
                        type="button"
                        class="ticket-chip"
                        :disabled="!canChange"
                        data-test="ticket-part-chip"
                        @click="phone ? (sheet = 'part') : undefined"
                    >
                        {{ ticket.unit || 'No part' }}
                    </button>
                    <button
                        v-if="phone"
                        type="button"
                        class="ticket-chip"
                        :disabled="!canChange"
                        data-test="ticket-owner-chip"
                        @click="sheet = 'owner'"
                    >
                        <span
                            v-if="ticket.assigned_to"
                            class="bg-primary/15 text-primary grid size-4 place-items-center rounded-full text-[8px] font-bold"
                            >{{ getInitials(ticket.assigned_to.name) }}</span
                        >
                        {{ ticket.assigned_to?.name ?? 'Nobody yet' }}
                    </button>
                </div>

                <!-- What it waits on, or why not: asked in place -->
                <div
                    v-if="asking"
                    class="bg-muted/50 mt-3 grid gap-2 rounded-lg border p-3"
                    data-test="ticket-reason-ask"
                >
                    <label class="text-sm font-medium" for="ticket-reason">{{
                        REASONS[asking]?.asks
                    }}</label>
                    <input
                        id="ticket-reason"
                        v-model="reason"
                        maxlength="500"
                        class="border-input bg-background h-9 rounded-md border px-3 text-sm"
                        :placeholder="REASONS[asking]?.hint"
                        data-test="ticket-reason"
                        @input="reasonMissing = ''"
                        @keydown.enter.prevent="keepReason"
                        @keydown.esc.stop.prevent="asking = null"
                    />
                    <InputError :message="reasonMissing || errors.reason" />
                    <div class="flex justify-end gap-2">
                        <Button variant="ghost" size="sm" @click="asking = null"
                            >Cancel</Button
                        >
                        <Button
                            size="sm"
                            :disabled="saving"
                            data-test="ticket-reason-save"
                            @click="keepReason"
                        >
                            Put {{ statusOf(asking).label.toLowerCase() }}
                        </Button>
                    </div>
                </div>
                <p
                    v-else-if="ticket.reason"
                    class="text-muted-foreground mt-2 pl-7.5 text-sm"
                    data-test="ticket-reason-line"
                >
                    {{
                        ticket.status === 'on_hold' ? 'Waiting on:' : 'Why not:'
                    }}
                    <span class="text-foreground">{{ ticket.reason }}</span>
                    <button
                        v-if="canChange"
                        type="button"
                        class="text-primary ml-1.5 text-xs hover:underline"
                        @click="setStatus(ticket.status)"
                    >
                        Change
                    </button>
                </p>
            </header>

            <!-- ------------------------------------------------------ Body -->
            <div
                class="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_280px]"
            >
                <div class="ticket-main space-y-6 px-5 py-5 sm:px-6">
                    <section>
                        <h3 class="ticket-h">
                            {{
                                ticket.type === 'bug'
                                    ? 'What goes wrong'
                                    : 'What it should do'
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
                                <span
                                    class="text-muted-foreground mr-auto text-xs"
                                    >Markdown: **bold**, - lists</span
                                >
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    @click="editingBody = false"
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
                        <p v-else class="text-muted-foreground text-sm">
                            Nothing written yet.
                        </p>
                    </section>

                    <section
                        v-if="ticket.type === 'bug'"
                        data-test="ticket-steps"
                    >
                        <h3 class="ticket-h">
                            How to make it happen again
                            <button
                                v-if="canChange && !editingRepro"
                                type="button"
                                class="ticket-act"
                                data-test="ticket-repro-edit"
                                @click="editRepro"
                            >
                                <Pencil class="size-3" /> Edit
                            </button>
                        </h3>
                        <div v-if="editingRepro" class="grid gap-3">
                            <TicketRepro
                                v-model:repro="reproDraft"
                                v-model:check="checkDraft"
                                :ticket="ticket"
                                :suites="suites"
                                :can-change="canChange"
                                :errors="errors"
                                inline
                            />
                            <div class="flex justify-end gap-2">
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    @click="editingRepro = false"
                                    >Cancel</Button
                                >
                                <Button
                                    size="sm"
                                    :disabled="saving"
                                    data-test="ticket-repro-done"
                                    @click="keepRepro"
                                    >Done</Button
                                >
                            </div>
                        </div>
                        <template v-else-if="saysRepro(ticket.repro)">
                            <ol
                                v-if="steps.length"
                                class="ticket-steps"
                                data-test="ticket-step-list"
                            >
                                <li v-for="(step, at) in steps" :key="at">
                                    {{ step }}
                                </li>
                            </ol>
                            <div
                                v-if="
                                    ticket.repro?.expected ||
                                    ticket.repro?.happens
                                "
                                class="mt-3 grid gap-2 sm:grid-cols-2"
                            >
                                <div class="ticket-outcome is-want">
                                    <small>Should happen</small>
                                    {{ ticket.repro?.expected || '—' }}
                                </div>
                                <div class="ticket-outcome is-got">
                                    <small>Happens instead</small>
                                    {{ ticket.repro?.happens || '—' }}
                                </div>
                            </div>
                        </template>
                        <p v-else class="text-muted-foreground text-sm">
                            Not said yet.
                        </p>
                    </section>

                    <section data-test="ticket-gallery">
                        <h3 class="ticket-h">
                            Pictures and videos
                            <span
                                v-if="ticket.pictures.length"
                                class="text-muted-foreground font-medium tracking-normal normal-case"
                                >{{ ticket.pictures.length }}</span
                            >
                        </h3>
                        <div class="grid grid-cols-3 gap-2 sm:grid-cols-4">
                            <div
                                v-for="(one, index) in ticket.pictures"
                                :key="`${one.src}-${index}`"
                                class="group relative"
                            >
                                <button
                                    type="button"
                                    class="bg-muted relative block aspect-[4/3] w-full overflow-hidden rounded-lg border"
                                    :aria-label="`Open ${one.name || (isVideo(one) ? 'the video' : 'the picture')}`"
                                    :data-test="
                                        isVideo(one)
                                            ? 'ticket-video'
                                            : 'ticket-picture'
                                    "
                                    @click="showMedia(index)"
                                >
                                    <template v-if="isVideo(one)">
                                        <video
                                            :src="`${one.src}#t=0.1`"
                                            class="size-full object-cover"
                                            preload="metadata"
                                            muted
                                            playsinline
                                        />
                                        <span
                                            class="absolute inset-0 grid place-items-center bg-black/20 text-white"
                                        >
                                            <Play class="size-6 fill-current" />
                                        </span>
                                    </template>
                                    <img
                                        v-else
                                        :src="one.src"
                                        :alt="one.name"
                                        class="size-full object-cover"
                                        loading="lazy"
                                    />
                                </button>
                                <Tip
                                    v-if="canChange"
                                    :text="
                                        isVideo(one)
                                            ? 'Take this video off'
                                            : 'Take this picture off'
                                    "
                                >
                                    <button
                                        type="button"
                                        class="bg-background absolute -top-1.5 -right-1.5 hidden size-6 items-center justify-center rounded-full border shadow-sm group-hover:flex focus-visible:flex max-sm:flex"
                                        :aria-label="
                                            isVideo(one)
                                                ? 'Take this video off'
                                                : 'Take this picture off'
                                        "
                                        @click="takeOff(index)"
                                    >
                                        <X class="size-3" />
                                    </button>
                                </Tip>
                            </div>
                            <template
                                v-if="canChange && ticket.pictures.length < 12"
                            >
                                <button
                                    type="button"
                                    class="ticket-add"
                                    data-test="ticket-add-picture"
                                    @click="
                                        ((pickKind = 'image'), (picking = true))
                                    "
                                >
                                    <ImagePlus class="size-4" /> Picture
                                </button>
                                <button
                                    type="button"
                                    class="ticket-add"
                                    data-test="ticket-add-video"
                                    @click="
                                        ((pickKind = 'video'), (picking = true))
                                    "
                                >
                                    <Video class="size-4" /> Video
                                </button>
                            </template>
                        </div>
                        <p
                            v-if="!canChange && !ticket.pictures.length"
                            class="text-muted-foreground text-sm"
                        >
                            None
                        </p>
                    </section>

                    <!-- On a phone the check is in the page -->
                    <section v-if="phone && hasCheck">
                        <h3 class="ticket-h">Browser check</h3>
                        <TicketCheckCard
                            ref="phoneCheck"
                            :ticket="ticket"
                            :can-change="canChange"
                            named
                        />
                    </section>

                    <!-- On a phone, with no side for it: the code it was found and fixed in -->
                    <dl v-if="phone" class="text-sm">
                        <TicketCodeField
                            :ticket="ticket"
                            :can-change="canChange"
                            :saving="saving"
                            :errors="errors"
                            @save="
                                (changes, done) => save(changes, 'Saved', done)
                            "
                        />
                    </dl>

                    <section data-test="ticket-activity">
                        <h3 class="ticket-h">Activity</h3>
                        <ul class="space-y-2.5">
                            <li
                                v-for="(line, at) in lines"
                                :key="at"
                                class="flex items-start gap-2.5 text-sm"
                            >
                                <span
                                    class="bg-muted text-muted-foreground mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-semibold"
                                    >{{
                                        line.who ? getInitials(line.who) : '·'
                                    }}</span
                                >
                                <span class="min-w-0 break-words">
                                    {{ line.text }}
                                    <span
                                        v-if="line.at"
                                        class="text-muted-foreground text-xs"
                                        >·
                                        {{ formatRelativeTime(line.at) }}</span
                                    >
                                </span>
                            </li>
                        </ul>
                    </section>
                </div>

                <!-- ------------------------------------------------- Side -->
                <aside
                    v-if="!phone"
                    class="bg-muted/30 space-y-5 border-l px-5 py-5"
                    data-test="ticket-side"
                >
                    <dl class="grid gap-3 text-sm">
                        <div class="ticket-field">
                            <dt>Status</dt>
                            <dd>
                                <TicketPick
                                    :model-value="ticket.status"
                                    :options="STATUSES"
                                    label="Status"
                                    :disabled="!canChange"
                                    data-test="ticket-status"
                                    @update:model-value="
                                        setStatus($event as TicketStatus)
                                    "
                                />
                            </dd>
                        </div>
                        <div class="ticket-field">
                            <dt>Priority</dt>
                            <dd>
                                <TicketPick
                                    :model-value="ticket.priority"
                                    :options="PRIORITIES"
                                    label="Priority"
                                    :disabled="!canChange"
                                    data-test="ticket-priority"
                                    @update:model-value="setPriority"
                                />
                            </dd>
                        </div>
                        <div class="ticket-field">
                            <dt>Given to</dt>
                            <dd>
                                <TicketPick
                                    :model-value="
                                        String(ticket.assigned_to?.id ?? NOBODY)
                                    "
                                    :options="assignees"
                                    label="Given to"
                                    :disabled="!canChange"
                                    data-test="ticket-assignee"
                                    @update:model-value="setAssignee"
                                />
                            </dd>
                        </div>
                        <div class="ticket-field">
                            <dt>Part</dt>
                            <dd>
                                <PickOrAdd
                                    :model-value="ticket.unit"
                                    :options="units"
                                    label="Part"
                                    placeholder="Which part it is about"
                                    add-label="New part"
                                    :max-length="64"
                                    clearable
                                    :disabled="!canChange"
                                    data-test="ticket-unit"
                                    @update:model-value="setPart"
                                />
                            </dd>
                        </div>
                        <TicketCodeField
                            :ticket="ticket"
                            :can-change="canChange"
                            :saving="saving"
                            :errors="errors"
                            @save="
                                (changes, done) => save(changes, 'Saved', done)
                            "
                        />
                        <div class="ticket-field">
                            <dt>Filed</dt>
                            <dd class="text-muted-foreground">
                                {{ formatRelativeTime(ticket.created_at) }}
                                <template v-if="ticket.created_by"
                                    >by {{ ticket.created_by.name }}</template
                                >
                            </dd>
                        </div>
                        <div
                            v-if="ticket.asked_in || requests.length"
                            class="ticket-field"
                        >
                            <dt>Asked in</dt>
                            <dd class="grid gap-1">
                                <Link
                                    v-if="ticket.asked_in"
                                    :href="showChat(ticket.asked_in.ref_id)"
                                    class="text-primary truncate hover:underline"
                                    data-test="ticket-asked-in"
                                    >{{ ticket.asked_in.title }}</Link
                                >
                                <Link
                                    v-for="one in requests"
                                    :key="one.code"
                                    :href="one.url"
                                    class="min-w-0 truncate"
                                    :title="one.said"
                                >
                                    <span class="text-primary font-medium">{{
                                        one.code
                                    }}</span>
                                    <span class="text-muted-foreground">
                                        · “{{ one.said }}”</span
                                    >
                                </Link>
                            </dd>
                        </div>
                    </dl>

                    <section v-if="hasCheck || ticket.check?.gone">
                        <h3 class="ticket-h">Browser check</h3>
                        <TicketCheckCard
                            ref="check"
                            :ticket="ticket"
                            :can-change="canChange"
                            named
                        />
                    </section>

                    <Button
                        variant="outline"
                        class="w-full"
                        data-test="ticket-discuss"
                        @click="emit('discuss')"
                    >
                        <MessagesSquare />
                        {{ ticket.chat ? 'Open chat' : 'Discuss' }}
                        <span v-if="messages" class="text-muted-foreground"
                            >· {{ messages }}
                            {{ messages === 1 ? 'message' : 'messages' }}</span
                        >
                    </Button>
                    <!-- Where it has got to, said in its discussion -->
                    <UpdateCard
                        v-if="latest"
                        :who="latest.who ?? 'Someone'"
                        :at="latest.at"
                        :doc="latest.doc"
                        :text="latest.text.replace(`${latest.who}: `, '')"
                        compact
                        class="-mt-2"
                        data-test="ticket-latest"
                    />
                </aside>
            </div>

            <!-- On a phone, what one does most, along the foot -->
            <footer
                v-if="phone"
                class="flex gap-2 border-t px-4 py-3"
                data-test="ticket-foot"
            >
                <Button
                    variant="outline"
                    class="flex-1"
                    data-test="ticket-discuss"
                    @click="emit('discuss')"
                >
                    <MessagesSquare /> Discuss
                    <span v-if="messages" class="text-muted-foreground"
                        >· {{ messages }}</span
                    >
                </Button>
                <Button
                    v-if="hasCheck && canChange"
                    class="flex-1"
                    :disabled="phoneCheck?.going || phoneCheck?.starting"
                    data-test="ticket-run-foot"
                    @click="phoneCheck?.runIt()"
                >
                    <Play /> Run the check
                </Button>
            </footer>
        </DialogContent>
    </Dialog>

    <!-- A phone's facts: their choices, from the foot of the screen -->
    <Sheet :open="sheet !== null" @update:open="$event || (sheet = null)">
        <SheetContent
            side="bottom"
            class="rounded-t-2xl pb-6"
            data-test="ticket-sheet"
        >
            <SheetHeader class="pb-1">
                <SheetTitle>{{ sheet ? SHEET_TITLES[sheet] : '' }}</SheetTitle>
                <SheetDescription class="sr-only">Choose one</SheetDescription>
            </SheetHeader>
            <div class="grid gap-1 px-4">
                <button
                    v-for="one in sheetOptions"
                    :key="one.value"
                    type="button"
                    class="hover:bg-muted flex h-11 items-center justify-between rounded-md px-3 text-left text-sm"
                    :class="{ 'bg-muted font-medium': one.on }"
                    :data-pick="one.value"
                    @click="choose(one.value)"
                >
                    {{ one.label }}
                    <span v-if="one.on" class="text-primary">✓</span>
                </button>
            </div>
        </SheetContent>
    </Sheet>

    <MediaPickerDialog
        v-model:open="picking"
        :kind="pickKind"
        destination="the ticket"
        @insert="addMedia"
    />
</template>

<style scoped>
.ticket-chip {
    display: inline-flex;
    height: 1.625rem;
    align-items: center;
    gap: 0.375rem;
    padding: 0 0.625rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--background);
    font-size: 0.75rem;
    font-weight: 500;
    cursor: pointer;
}

.ticket-chip:hover:not(:disabled) {
    background: var(--muted);
}

.ticket-chip:disabled {
    cursor: default;
}

.ticket-h {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.625rem;
    color: var(--muted-foreground);
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
}

.ticket-act {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    margin-left: auto;
    color: var(--primary);
    font-size: 0.75rem;
    font-weight: 500;
    letter-spacing: 0;
    text-transform: none;
}

.ticket-act:hover {
    text-decoration: underline;
}

.ticket-prose {
    margin: -0.375rem;
    padding: 0.375rem;
    border-radius: var(--radius-md);
}

.ticket-prose.cursor-text:hover {
    background: color-mix(in oklab, var(--muted) 55%, transparent);
}

.ticket-steps {
    display: grid;
    gap: 0.5rem;
    counter-reset: step;
}

.ticket-steps li {
    display: flex;
    gap: 0.625rem;
    font-size: 0.875rem;
    counter-increment: step;
}

.ticket-steps li::before {
    display: grid;
    width: 1.375rem;
    height: 1.375rem;
    flex-shrink: 0;
    place-items: center;
    border-radius: 999px;
    background: var(--muted);
    color: var(--muted-foreground);
    content: counter(step);
    font-size: 0.6875rem;
    font-weight: 600;
}

.ticket-outcome {
    padding: 0.625rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
}

.ticket-outcome small {
    display: block;
    margin-bottom: 0.125rem;
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.03em;
    text-transform: uppercase;
}

.ticket-outcome.is-want small {
    color: rgb(5 150 105);
}

.ticket-outcome.is-got small {
    color: rgb(225 29 72);
}

.ticket-add {
    display: flex;
    aspect-ratio: 4 / 3;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.25rem;
    border: 1px dashed var(--border);
    border-radius: var(--radius-lg);
    color: var(--muted-foreground);
    font-size: 0.75rem;
}

.ticket-add:hover {
    border-color: color-mix(in oklab, var(--foreground) 40%, transparent);
    color: var(--foreground);
}

.ticket-field {
    display: grid;
    gap: 0.25rem;
}

.ticket-field dt {
    color: var(--muted-foreground);
    font-size: 0.75rem;
    font-weight: 500;
}
</style>
