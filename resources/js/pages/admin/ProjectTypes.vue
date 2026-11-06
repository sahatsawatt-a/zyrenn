<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import { LayoutGrid, Plus, Trash2, User } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import SidebarGroups from '@/components/app/SidebarGroups.vue';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import FoldSection from '@/components/common/FoldSection.vue';
import NameDialog from '@/components/common/NameDialog.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import Tip from '@/components/common/Tip.vue';
import IconByName from '@/components/icons/IconByName.vue';
import IconPicker from '@/components/icons/IconPicker.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import GroupsEditor from '@/features/apps/GroupsEditor.vue';
import { IN_HELP } from '@/lib/appFamilies';
import { update as savePersonal } from '@/routes/admin/personal-layout';
import { destroy, store, update } from '@/routes/admin/project-types';
import type { AppGroup, AppKey, ProjectType } from '@/types/apps';

// The project types, for the app's admins: each a template of the sidebar's
// groups and the apps a new project of it starts with -- and the layout of
// everyone's own space, kept the same way. What the sidebar will look like
// is drawn beside it, as it changes.

type Kept = ProjectType & { projects: number };
type Layout = { groups: AppGroup[]; on: AppKey[] };

const props = defineProps<{
    types: Kept[];
    personal: Layout;
    apps: { key: AppKey; project_only: boolean }[];
}>();

const PERSONAL = '__personal__';

// The one chosen is kept in the address, so a reload -- or a link to it --
// opens the same one rather than the first
const inAddress = () => {
    const key = new URL(window.location.href).searchParams.get('type');

    return key === 'personal'
        ? PERSONAL
        : props.types.some((one) => one.key === key)
          ? key
          : null;
};

const chosen = ref<string>(inAddress() ?? props.types[0]?.key ?? PERSONAL);

watch(chosen, (key) => {
    const url = new URL(window.location.href);

    url.searchParams.set('type', key === PERSONAL ? 'personal' : key);
    window.history.replaceState(window.history.state, '', url);
});
const type = computed(
    () => props.types.find((one) => one.key === chosen.value) ?? null,
);

// Every change goes to the server one at a time, in the order it was made,
// so none overtakes or cancels another; while one is out, only the newest
// of each kind waits (each sends the whole of what it changes)
const waiting = new Map<string, (done: () => void) => void>();
// Whether anything is still on its way (the page says so, for a test)
const sending = ref(false);

const pump = () => {
    const next = sending.value ? null : waiting.entries().next().value;

    if (next) {
        const [kind, send] = next;

        waiting.delete(kind);
        sending.value = true;
        send(() => {
            sending.value = false;
            pump();
        });
    }
};

const queue = (kind: string, send: (done: () => void) => void) => {
    waiting.delete(kind);
    waiting.set(kind, send);
    pump();
};

const saving = { preserveScroll: true, preserveState: true, async: true };

const refused = (errors: Record<string, string>) =>
    toast.error(Object.values(errors)[0] ?? 'That could not be saved.');

// A layout changed is shown at once, and until the server has the last of
// its changes: then the props have it
const drafts = ref<Record<string, Layout>>({});

const layout = computed<Layout>(
    () =>
        drafts.value[chosen.value] ??
        (type.value
            ? { groups: type.value.groups, on: type.value.on }
            : props.personal),
);

// The groups as they can be arranged: what is in the Help menu (Parts) is
// left out, and drops away when a layout is next saved
const placeable = computed(() =>
    layout.value.groups.map((group) => ({
        ...group,
        apps: group.apps.filter((key) => !IN_HELP.includes(key)),
    })),
);

// A person's own space has no project-only apps; what is in the Help menu
// (Parts) is no app to place
const available = computed(() =>
    props.apps
        .filter((app) => !IN_HELP.includes(app.key))
        .filter((app) => type.value || !app.project_only)
        .map((app) => app.key),
);

const save = (
    key: string,
    field: string,
    patch: Partial<Omit<ProjectType, 'key'>>,
    after: () => void = () => {},
) =>
    queue(`${field}:${key}`, (done) =>
        router.patch(update(key).url, patch, {
            ...saving,
            onError: refused,
            onFinish: () => {
                after();
                done();
            },
        }),
    );

const relayout = (next: Layout) => {
    const place = chosen.value;
    const kind = `layout:${place}`;
    // Shown as it is until the server has the last of it
    const settled = () => {
        if (!waiting.has(kind)) {
            const { [place]: _, ...rest } = drafts.value;

            drafts.value = rest;
        }
    };

    drafts.value = { ...drafts.value, [place]: next };

    if (type.value) {
        save(place, 'layout', next, settled);
    } else {
        queue(kind, (done) =>
            router.put(savePersonal().url, next, {
                ...saving,
                onError: refused,
                onFinish: () => {
                    settled();
                    done();
                },
            }),
        );
    }
};

const setText = (field: 'name' | 'description', value: string) => {
    const text = value.trim();

    if (
        type.value &&
        (field === 'description' || text) &&
        text !== type.value[field]
    ) {
        save(type.value.key, field, { [field]: text });
    }
};

// ------------------------------------------------------------ A new one
const adding = ref(false);

const add = (name: string) =>
    queue(`add:${name}`, (done) =>
        router.post(
            store().url,
            { name },
            {
                ...saving,
                onSuccess: () => {
                    adding.value = false;
                    chosen.value =
                        props.types.findLast((one) => one.name === name)?.key ??
                        chosen.value;
                },
                onError: refused,
                onFinish: done,
            },
        ),
    );

// ------------------------------------------------------- Taking one away
const removing = ref<Kept | null>(null);
// What a type's projects become when it goes
const moveTo = ref<string>('');
const removeOpen = computed({
    get: () => removing.value !== null,
    set: (open) => {
        if (!open) {
            removing.value = null;
        }
    },
});
const others = computed(() =>
    props.types.filter((one) => one.key !== removing.value?.key),
);

const askRemove = (going: Kept | null = type.value) => {
    removing.value = going;
    moveTo.value =
        others.value.find((one) => one.key === 'general')?.key ??
        others.value[0]?.key ??
        '';
};

const remove = () => {
    const going = removing.value;
    const moving = !!going?.projects;

    if (!going) {
        return;
    }

    queue(`remove:${going.key}`, (done) =>
        router.delete(destroy(going.key).url, {
            ...saving,
            data: moving ? { move_to: moveTo.value } : {},
            onSuccess: () => {
                removing.value = null;
                chosen.value = props.types[0]?.key ?? PERSONAL;
            },
            onError: (errors) =>
                // A project was made of it since the page was opened: with
                // the counts as they are now, ask what its projects become
                !moving && errors.move_to
                    ? router.reload({
                          only: ['types'],
                          onSuccess: () =>
                              askRemove(
                                  props.types.find(
                                      (one) => one.key === going.key,
                                  ) ?? null,
                              ),
                      })
                    : refused(errors),
            onFinish: done,
        }),
    );
};

// ---------------------------------------------------------------- Preview
const off = computed(() =>
    layout.value.groups
        .flatMap((group) => group.apps)
        .filter((key) => !layout.value.on.includes(key)),
);
const previewOpen = ref(false);
// A type's sidebar is a project's: drawn as for one, so the apps only
// projects have are in it (nothing in a preview is followed)
const previewProject = computed(() => (type.value ? 'preview' : null));
</script>

<template>
    <Head title="Project types" />

    <div
        class="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6"
        :data-saving="sending || undefined"
    >
        <PageHeader
            :icon="LayoutGrid"
            title="Project types"
            description="How each kind of project groups its apps in the sidebar, and which a new one starts with. Only admins see this."
        />

        <div class="types-layout">
            <!-- Which to edit: a list beside it, or on a phone a choice -->
            <nav class="types-list" aria-label="Project types">
                <ul class="flex flex-col gap-0.5">
                    <li v-for="one in types" :key="one.key">
                        <button
                            type="button"
                            class="types-item"
                            :class="{ 'types-chosen': chosen === one.key }"
                            :aria-current="
                                chosen === one.key ? 'true' : undefined
                            "
                            :data-type="one.key"
                            @click="chosen = one.key"
                        >
                            <IconByName
                                :name="one.icon"
                                class="size-4 shrink-0"
                            />
                            <span class="min-w-0 flex-1 truncate">{{
                                one.name
                            }}</span>
                            <span
                                v-if="one.projects"
                                class="text-muted-foreground text-xs"
                                >{{ one.projects }}</span
                            >
                        </button>
                    </li>
                </ul>
                <Button
                    variant="ghost"
                    size="sm"
                    class="justify-start"
                    data-test="type-add"
                    @click="adding = true"
                >
                    <Plus /> New type
                </Button>
                <div class="border-t pt-2">
                    <button
                        type="button"
                        class="types-item"
                        :class="{ 'types-chosen': chosen === PERSONAL }"
                        data-type="personal"
                        @click="chosen = PERSONAL"
                    >
                        <User class="size-4 shrink-0" />
                        <span class="flex-1">Personal space</span>
                    </button>
                </div>
            </nav>

            <div class="types-pick">
                <Select v-model="chosen">
                    <SelectTrigger
                        class="min-w-0 flex-1"
                        aria-label="Which to edit"
                        data-test="type-pick"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="one in types"
                            :key="one.key"
                            :value="one.key"
                            >{{ one.name }}</SelectItem
                        >
                        <SelectSeparator />
                        <SelectItem :value="PERSONAL"
                            >Personal space</SelectItem
                        >
                    </SelectContent>
                </Select>
                <Tip text="New type">
                    <Button
                        variant="outline"
                        size="icon"
                        aria-label="New type"
                        @click="adding = true"
                    >
                        <Plus />
                    </Button>
                </Tip>
            </div>

            <!-- The one chosen -->
            <section
                class="flex min-w-0 flex-col gap-3"
                data-test="type-editor"
            >
                <template v-if="type">
                    <div class="flex items-center gap-2">
                        <IconPicker
                            :key="type.key"
                            :model-value="type.icon"
                            :label="`${type.name}'s icon`"
                            @update:model-value="
                                $event &&
                                save(type.key, 'icon', { icon: $event })
                            "
                        />
                        <Input
                            :key="`name-${type.key}-${type.name}`"
                            :model-value="type.name"
                            class="min-w-0 flex-1 font-medium"
                            aria-label="Name"
                            maxlength="60"
                            data-test="type-name"
                            @change="
                                setText(
                                    'name',
                                    ($event.target as HTMLInputElement).value,
                                )
                            "
                        />
                        <Tip
                            :text="
                                types.length > 1
                                    ? 'Take this type away'
                                    : 'The last type stays'
                            "
                        >
                            <span>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label="Take this type away"
                                    :disabled="types.length < 2"
                                    data-test="type-remove"
                                    @click="askRemove()"
                                >
                                    <Trash2 />
                                </Button>
                            </span>
                        </Tip>
                    </div>
                    <Input
                        :key="`about-${type.key}-${type.description}`"
                        :model-value="type.description"
                        placeholder="What it is for, said when a project is made"
                        aria-label="Description"
                        maxlength="200"
                        data-test="type-description"
                        @change="
                            setText(
                                'description',
                                ($event.target as HTMLInputElement).value,
                            )
                        "
                    />
                    <p class="text-muted-foreground text-xs">
                        <template v-if="type.projects">
                            {{ type.projects }}
                            {{
                                type.projects === 1
                                    ? 'project is'
                                    : 'projects are'
                            }}
                            of this type: they are grouped as it is, and keep
                            the apps they have on.
                        </template>
                        <template v-else
                            >No project is of this type yet.</template
                        >
                        A switch on is an app a new project starts with.
                    </p>
                </template>
                <template v-else>
                    <h2 class="font-medium">Personal space</h2>
                    <p class="text-muted-foreground text-xs">
                        How everyone's own space groups its apps. A switch on is
                        an app someone starts with; each can switch theirs in
                        their settings. Apps only for projects aren't here.
                    </p>
                </template>

                <GroupsEditor
                    :key="chosen"
                    :groups="placeable"
                    :on="layout.on"
                    :available="available"
                    :on-label="type ? 'On for a new project' : 'On at first'"
                    @update="relayout"
                />
            </section>

            <!-- What the sidebar will look like: beside it, or on a phone
                 folded away under it -->
            <aside class="types-preview" aria-label="Preview">
                <p class="types-preview-title">Preview</p>
                <div class="types-sidebar" data-test="type-preview">
                    <SidebarGroups
                        :groups="layout.groups"
                        :off="off"
                        :project="previewProject"
                        preview
                    />
                </div>
                <p class="text-muted-foreground text-xs">
                    Faded: in its place, but off until switched on.
                </p>
            </aside>
            <FoldSection
                v-model:open="previewOpen"
                title="Preview"
                class="types-preview-fold"
            >
                <div class="types-sidebar">
                    <SidebarGroups
                        v-if="previewOpen"
                        :groups="layout.groups"
                        :off="off"
                        :project="previewProject"
                        preview
                    />
                </div>
            </FoldSection>
        </div>

        <NameDialog
            v-model:open="adding"
            title="New project type"
            submit-label="Add"
            @submit="add"
        />

        <!-- Taking away one no project is of -->
        <DeleteDialog
            v-if="removing && !removing.projects"
            v-model:open="removeOpen"
            :name="removing.name"
            description="New projects can no longer be of this type."
            @confirm="remove"
        />
        <!-- Taking away one in use: its projects become another first -->
        <Dialog v-if="removing && removing.projects" v-model:open="removeOpen">
            <DialogContent class="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Take “{{ removing.name }}” away?</DialogTitle>
                    <DialogDescription>
                        {{ removing.projects }}
                        {{
                            removing.projects === 1
                                ? 'project is'
                                : 'projects are'
                        }}
                        of this type. They keep every app they have on, and
                        become:
                    </DialogDescription>
                </DialogHeader>
                <Select v-model="moveTo">
                    <SelectTrigger
                        aria-label="What its projects become"
                        data-test="type-move-to"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="one in others"
                            :key="one.key"
                            :value="one.key"
                            >{{ one.name }}</SelectItem
                        >
                    </SelectContent>
                </Select>
                <DialogFooter>
                    <Button variant="outline" @click="removing = null"
                        >Keep it</Button
                    >
                    <Button
                        variant="destructive"
                        :disabled="!moveTo"
                        data-test="type-remove-confirm"
                        @click="remove"
                        >Take it away</Button
                    >
                </DialogFooter>
            </DialogContent>
        </Dialog>
    </div>
</template>

<style scoped>
.types-layout {
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr);
}

.types-list,
.types-preview {
    display: none;
}

.types-pick {
    display: flex;
    gap: 0.5rem;
}

@media (min-width: 768px) {
    .types-layout {
        grid-template-columns: 13rem minmax(0, 1fr);
        align-items: start;
    }

    .types-list {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }

    .types-pick {
        display: none;
    }
}

@media (min-width: 1100px) {
    .types-layout {
        grid-template-columns: 13rem minmax(0, 1fr) 16rem;
    }

    .types-preview {
        position: sticky;
        top: 1rem;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }

    .types-preview-fold {
        display: none;
    }
}

.types-item {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    padding: 0.375rem 0.5rem;
    font-size: 0.875rem;
    text-align: left;
    border-radius: var(--radius-md);
}

.types-item:hover {
    background-color: var(--muted);
}

.types-chosen {
    font-weight: 500;
    background-color: var(--accent);
}

.types-preview-title {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--muted-foreground);
}

.types-sidebar {
    width: 16rem;
    max-width: 100%;
    overflow: hidden;
    border: 1px solid var(--sidebar-border);
    border-radius: var(--radius-xl);
    background-color: var(--sidebar);
}
</style>
