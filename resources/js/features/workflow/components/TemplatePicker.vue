<script setup lang="ts">
import { Link, router } from '@inertiajs/vue3';
import { ArrowLeft, Check, LayoutTemplate } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import InputError from '@/components/common/InputError.vue';
import SearchField from '@/components/common/SearchField.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import { groupTone } from '@/features/workflow/steps';
import { owned } from '@/lib/projects';
import { index as connectionsIndex } from '@/routes/connections';
import { store as projectStore } from '@/routes/projects/workflows';
import { store as ownStore } from '@/routes/workflows';

// A workflow made from a template, already joined up, in two steps that
// always fit the screen: choose one -- found by its words, by what it is
// for, or among those that can be made now, every connection they need
// there already or none needed -- then the connections it needs, each from
// one's own, with its steps in view before it is made.

type Template = {
    key: string;
    title: string;
    category: string;
    summary: string;
    description: string;
    // service => what it is called here ("Bot", "AI connection")
    needs: Record<string, string>;
    groups: { key: string; label: string }[];
    steps: { label: string; group: string; type: string }[];
};

type OwnConnection = {
    ref_id: string;
    name: string;
    service: string;
    ai: boolean;
};

const props = defineProps<{
    templates: Template[];
    categories?: Record<string, string>;
    connections: OwnConnection[];
    folder: string | null;
}>();

const open = ref(false);
const chosen = ref<Template | null>(null);
const picked = ref<Record<string, string | null>>({});
const errors = ref<Record<string, string>>({});
const making = ref(false);
const finding = ref('');
const category = ref('all');
// Every template, or only those that can be made now
const only = ref<'all' | 'ready'>('all');

const store = owned(ownStore, projectStore);

// Opened afresh at the list each time
watch(open, (now) => {
    if (now) {
        chosen.value = null;
        finding.value = '';
        category.value = 'all';
        only.value = 'all';
    }
});

const offeredFor = (service: string) =>
    props.connections
        .filter((c) => (service === 'ai' ? c.ai : c.service === service))
        .map((c) => ({ value: c.ref_id, label: c.name }));

const has = (service: string) => offeredFor(service).length > 0;

// Made at once: each connection it needs is there, or it needs none
const readyNow = (template: Template) => Object.keys(template.needs).every(has);

const listed = computed(() =>
    only.value === 'ready' ? props.templates.filter(readyNow) : props.templates,
);
const readyCount = computed(() => props.templates.filter(readyNow).length);

// Only the kinds there are templates of, in their own order
const kinds = computed(() =>
    Object.entries(props.categories ?? {}).filter(([key]) =>
        listed.value.some((template) => template.category === key),
    ),
);

// A kind with nothing ready goes back to all of them
watch(kinds, (now) => {
    if (!now.some(([key]) => key === category.value)) {
        category.value = 'all';
    }
});

const shown = computed(() => {
    const words = finding.value.trim().toLowerCase();

    return listed.value.filter(
        (template) =>
            (category.value === 'all' ||
                template.category === category.value) &&
            (words === '' ||
                [
                    template.title,
                    template.description,
                    ...template.groups.map((group) => group.label),
                ]
                    .join(' ')
                    .toLowerCase()
                    .includes(words)),
    );
});

const choose = (template: Template) => {
    chosen.value = template;
    errors.value = {};
    // One of a kind is chosen already
    picked.value = Object.fromEntries(
        Object.keys(template.needs).map((service) => {
            const offered = offeredFor(service);

            return [service, offered.length === 1 ? offered[0].value : null];
        }),
    );
};

const ready = computed(
    () =>
        chosen.value !== null &&
        Object.keys(chosen.value.needs).every((s) => picked.value[s]),
);

function make() {
    if (!chosen.value) {
        return;
    }

    router.post(
        store().url,
        {
            template: chosen.value.key,
            connections: picked.value,
            folder: props.folder,
        },
        {
            onStart: () => (making.value = true),
            onFinish: () => (making.value = false),
            onError: (problems) => (errors.value = problems),
        },
    );
}
</script>

<template>
    <Button variant="outline" data-from-template @click="open = true">
        <LayoutTemplate />
        From a template
    </Button>

    <Dialog v-model:open="open">
        <DialogContent
            class="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"
            data-template-picker
        >
            <!-- Choose: found by words or by kind; the list alone scrolls -->
            <template v-if="!chosen">
                <DialogHeader class="space-y-3 border-b p-4 pr-12">
                    <div>
                        <DialogTitle>Start from a template</DialogTitle>
                        <DialogDescription>
                            Already joined up; change anything after.
                        </DialogDescription>
                    </div>
                    <SearchField
                        v-model="finding"
                        placeholder="Find a template"
                        data-template-find
                    />
                    <div
                        class="bg-muted/60 grid grid-cols-2 gap-0.5 rounded-md p-0.5 text-xs font-medium"
                        role="tablist"
                        aria-label="Which templates"
                    >
                        <button
                            v-for="[key, label] in [
                                ['all', 'All'],
                                ['ready', 'Ready to use'],
                            ] as const"
                            :key="key"
                            type="button"
                            role="tab"
                            class="rounded px-2 py-1.5 transition-colors"
                            :class="
                                only === key
                                    ? 'bg-background text-foreground shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground'
                            "
                            :aria-selected="only === key"
                            :data-template-only="key"
                            @click="only = key"
                        >
                            {{ label }}
                            <span
                                v-if="key === 'ready'"
                                class="tabular-nums opacity-60"
                                >{{ readyCount }}</span
                            >
                        </button>
                    </div>
                    <div
                        v-if="kinds.length > 1"
                        class="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5"
                        role="group"
                        aria-label="What it is for"
                    >
                        <button
                            v-for="[key, label] in [['all', 'All'], ...kinds]"
                            :key="key"
                            type="button"
                            class="shrink-0 rounded-full border px-3 py-1 text-xs transition-colors"
                            :class="
                                category === key
                                    ? 'border-primary bg-primary/10 text-primary'
                                    : 'hover:bg-muted'
                            "
                            :aria-pressed="category === key"
                            :data-template-category="key"
                            @click="category = key"
                        >
                            {{ label }}
                        </button>
                    </div>
                </DialogHeader>

                <div class="min-h-0 flex-1 overflow-y-auto p-4">
                    <p
                        v-if="!shown.length && only === 'ready' && !readyCount"
                        class="text-muted-foreground py-8 text-center text-sm"
                        data-template-none-ready
                    >
                        None can be made yet: each needs a connection there
                        isn't one of. Add it in
                        <Link
                            :href="connectionsIndex().url"
                            class="text-primary underline-offset-2 hover:underline"
                            >Connections</Link
                        >.
                    </p>
                    <p
                        v-else-if="!shown.length"
                        class="text-muted-foreground py-8 text-center text-sm"
                    >
                        No template is about that.
                    </p>
                    <div class="grid gap-2 sm:grid-cols-2">
                        <button
                            v-for="template in shown"
                            :key="template.key"
                            type="button"
                            class="hover:bg-muted/50 flex flex-col gap-2 rounded-lg border p-3 text-left transition-colors"
                            :data-template="template.key"
                            @click="choose(template)"
                        >
                            <span class="text-sm leading-snug font-medium">{{
                                template.title
                            }}</span>
                            <span
                                class="text-muted-foreground line-clamp-2 text-xs"
                                >{{ template.summary }}</span
                            >
                            <span class="mt-auto flex flex-wrap gap-1">
                                <span
                                    v-for="group in template.groups"
                                    :key="group.key"
                                    class="rounded px-1.5 py-0.5 text-[11px] font-medium"
                                    :class="groupTone(group.key).tile"
                                    >{{ group.label }}</span
                                >
                            </span>
                            <span
                                v-if="!Object.keys(template.needs).length"
                                class="text-muted-foreground text-[11px]"
                                >Needs nothing</span
                            >
                            <span
                                v-if="Object.keys(template.needs).length"
                                class="text-muted-foreground flex flex-wrap gap-x-2 gap-y-0.5 text-[11px]"
                            >
                                <span>Needs</span>
                                <span
                                    v-for="(label, service) in template.needs"
                                    :key="service"
                                    :data-template-need="
                                        has(String(service))
                                            ? 'there'
                                            : 'missing'
                                    "
                                    class="inline-flex items-center gap-0.5"
                                    :class="{
                                        'text-emerald-600 dark:text-emerald-400':
                                            has(String(service)),
                                    }"
                                >
                                    <Check
                                        v-if="has(String(service))"
                                        class="size-3"
                                    />
                                    {{ label }}
                                </span>
                            </span>
                        </button>
                    </div>
                </div>
            </template>

            <!-- Set up: what it is made of, and what it is joined to -->
            <template v-else>
                <DialogHeader class="border-b p-4 pr-12">
                    <button
                        type="button"
                        class="text-muted-foreground hover:text-foreground mb-1 -ml-1 inline-flex w-fit items-center gap-1 text-xs"
                        data-template-back
                        @click="chosen = null"
                    >
                        <ArrowLeft class="size-3.5" /> All templates
                    </button>
                    <DialogTitle>{{ chosen.title }}</DialogTitle>
                    <DialogDescription class="text-sm">
                        {{ chosen.description }}
                    </DialogDescription>
                </DialogHeader>

                <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                    <div
                        v-if="Object.keys(chosen.needs).length"
                        class="grid gap-3"
                    >
                        <div
                            v-for="(label, service) in chosen.needs"
                            :key="service"
                            class="grid gap-1.5"
                        >
                            <Label>{{ label }}</Label>
                            <PickOne
                                :model-value="picked[service]"
                                :options="offeredFor(String(service))"
                                :placeholder="`Choose your ${label}…`"
                                @update:model-value="picked[service] = $event"
                            />
                            <p
                                v-if="!has(String(service))"
                                class="text-muted-foreground text-xs"
                            >
                                Add one in Connections first.
                                <Link
                                    :href="connectionsIndex().url"
                                    class="text-primary underline-offset-2 hover:underline"
                                    >Connections</Link
                                >
                            </p>
                            <InputError
                                :message="errors[`connections.${service}`]"
                            />
                        </div>
                    </div>

                    <div class="space-y-1.5">
                        <p class="text-muted-foreground text-xs font-medium">
                            Its steps · {{ chosen.steps.length }}
                        </p>
                        <ol class="space-y-1" data-template-steps>
                            <li
                                v-for="(step, at) in chosen.steps.slice(0, 12)"
                                :key="at"
                                class="flex items-center gap-2 text-sm"
                            >
                                <span
                                    class="size-2 shrink-0 rounded-full"
                                    :class="groupTone(step.group).strip"
                                />
                                {{ step.label }}
                            </li>
                            <li
                                v-if="chosen.steps.length > 12"
                                class="text-muted-foreground pl-4 text-xs"
                            >
                                and {{ chosen.steps.length - 12 }} more
                            </li>
                        </ol>
                    </div>
                </div>

                <div class="flex justify-end gap-2 border-t p-3">
                    <Button variant="ghost" @click="chosen = null">Back</Button>
                    <Button
                        :disabled="!ready || making"
                        data-make-from-template
                        @click="make"
                    >
                        Make it
                    </Button>
                </div>
            </template>
        </DialogContent>
    </Dialog>
</template>
