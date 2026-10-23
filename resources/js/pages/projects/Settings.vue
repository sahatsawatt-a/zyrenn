<script setup lang="ts">
import { Form, Head, Link, router, setLayoutProps } from '@inertiajs/vue3';
import {
    ChevronRight,
    FolderKanban,
    LogOut,
    Plug,
    UserMinus,
} from '@lucide/vue';
import { computed, ref, watchEffect } from 'vue';
import { toast } from 'vue-sonner';
import AppsEditor from '@/components/app/AppsEditor.vue';
import ProjectInvitations from '@/components/app/ProjectInvitations.vue';
import type { Invitation } from '@/components/app/ProjectInvitations.vue';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import IconByName from '@/components/icons/IconByName.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import Heading from '@/components/common/Heading.vue';
import InputError from '@/components/common/InputError.vue';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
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
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { getInitials } from '@/composables/useInitials';
import type { ProjectRole } from '@/lib/projects';
import { destroy, edit, update } from '@/routes/projects';
import { index as connectionsIndex } from '@/routes/projects/connections';
import * as members from '@/routes/projects/members';
import { update as updateApps } from '@/routes/projects/apps';
import { APPS } from '@/lib/apps';
import type { AppKey, ProjectType } from '@/types/apps';
import Tip from '@/components/common/Tip.vue';

type Member = {
    // The membership's, for changing or ending it
    ref_id: string;
    name: string;
    email: string;
    role: ProjectRole;
    is_me: boolean;
};

const props = defineProps<{
    settings: {
        ref_id: string;
        name: string;
        created_at: string;
        members: Member[];
        // Asked in before they had an account, and what sends it (#72)
        invitations?: Invitation[];
        invite_workflow?: { ref_id: string; title: string } | null;
        workflows?: { ref_id: string; title: string }[];
        can: {
            update: boolean;
            manage_members: boolean;
            delete: boolean;
            // Switch its apps and change its type: owners and editors
            apps?: boolean;
        };
    };
    // The project types there are, and this one's: its type and the apps on
    types: ProjectType[];
    apps: { type: string; on: AppKey[] };
}>();

watchEffect(() => {
    setLayoutProps({
        breadcrumbs: [
            { title: props.settings.name, href: edit(props.settings.ref_id) },
            { title: 'Settings', href: edit(props.settings.ref_id) },
        ],
    });
});

const roles: { value: ProjectRole; label: string }[] = [
    { value: 'owner', label: 'Owner' },
    { value: 'editor', label: 'Editor' },
    { value: 'viewer', label: 'Viewer' },
];

const me = computed(() =>
    props.settings.members.find((member) => member.is_me),
);

const membership = (member: Member) => ({
    project: props.settings.ref_id,
    membership: member.ref_id,
});

const firstError = (errors: Record<string, string>) =>
    toast.error(Object.values(errors)[0] ?? 'Something went wrong.');

const changeRole = (member: Member, role: string) =>
    router.patch(
        members.update.url(membership(member)),
        { role },
        { preserveScroll: true, onError: firstError },
    );

const removing = ref<Member | null>(null);

const removeMember = () => {
    if (!removing.value) {
        return;
    }

    router.delete(members.destroy.url(membership(removing.value)), {
        preserveScroll: true,
        onSuccess: () => (removing.value = null),
        onError: (errors) => {
            removing.value = null;
            firstError(errors);
        },
    });
};

// ------------------------------------------------------------------- Apps
// Owners and editors switch the project's apps; viewers see which are on
const changesApps = computed(() => props.settings.can.apps === true);

const typeNow = computed(
    () =>
        props.types.find((type) => type.key === props.apps.type) ??
        props.types[0] ??
        null,
);

const sendApps = (
    changes: Record<string, string | boolean | Record<string, boolean>>,
) =>
    router.patch(updateApps.url(props.settings.ref_id), changes, {
        preserveScroll: true,
        onError: firstError,
    });

const toggleApp = (key: AppKey, on: boolean) =>
    sendApps({ apps: { [key]: on } });

// A new type: asked first whether the apps it starts with come on too
const askingType = ref<ProjectType | null>(null);

// What the new type would switch on that is off now
const comingOn = computed(() =>
    (askingType.value?.on ?? []).filter(
        (key) => !props.apps.on.includes(key) && APPS[key],
    ),
);

const chooseType = (key: string) => {
    const type = props.types.find((one) => one.key === key);

    if (!type || type.key === props.apps.type) {
        return;
    }

    if (!type.on.some((app) => !props.apps.on.includes(app))) {
        sendApps({ type: type.key });

        return;
    }

    askingType.value = type;
};

const changeType = (switchOn: boolean) => {
    if (askingType.value) {
        sendApps({ type: askingType.value.key, switch_on: switchOn });
        askingType.value = null;
    }
};

const deleteOpen = ref(false);
const deleting = ref(false);

const remove = () =>
    router.delete(destroy.url(props.settings.ref_id), {
        onStart: () => (deleting.value = true),
        onFinish: () => (deleting.value = false),
    });
</script>

<template>
    <Head :title="`Settings · ${settings.name}`" />

    <div class="mx-auto flex w-full max-w-3xl flex-col gap-10 p-4 md:p-6">
        <PageHeader
            :icon="FolderKanban"
            :title="settings.name"
            description="A shared space. What is in it belongs to the project, not to whoever made it."
        />

        <section class="flex flex-col gap-6">
            <Heading
                variant="small"
                title="Name"
                :description="
                    settings.can.update
                        ? 'What everyone in the project sees it called.'
                        : 'Only the project’s owners can rename it.'
                "
            />

            <Form
                novalidate
                v-bind="update.form(settings.ref_id)"
                class="flex flex-col gap-4 sm:flex-row sm:items-start"
                :options="{ preserveScroll: true }"
                v-slot="{ errors, processing, recentlySuccessful }"
            >
                <div class="grid flex-1 gap-2">
                    <Label for="name" class="sr-only">Name</Label>
                    <Input
                        id="name"
                        name="name"
                        :default-value="settings.name"
                        :disabled="!settings.can.update"
                        maxlength="255"
                        required
                    />
                    <InputError :message="errors.name" />
                </div>
                <div v-if="settings.can.update" class="flex items-center gap-3">
                    <Button :disabled="processing">Save</Button>
                    <span
                        v-show="recentlySuccessful"
                        class="text-muted-foreground text-sm"
                        >Saved.</span
                    >
                </div>
            </Form>
        </section>

        <section id="apps" class="flex scroll-mt-6 flex-col gap-4">
            <Heading
                variant="small"
                title="Apps"
                :description="
                    changesApps
                        ? 'What the project’s sidebar shows. Switched off, an app is only out of sight: what is in it stays.'
                        : 'What the project’s sidebar shows. Its owners and editors choose them.'
                "
            />

            <div
                v-if="types.length"
                class="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3"
            >
                <Label for="project-type">Type</Label>
                <Select
                    :model-value="apps.type"
                    :disabled="!changesApps"
                    @update:model-value="chooseType(String($event))"
                >
                    <SelectTrigger
                        id="project-type"
                        class="w-full sm:w-64"
                        data-test="project-type-select"
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem
                            v-for="type in types"
                            :key="type.key"
                            :value="type.key"
                            :data-type="type.key"
                        >
                            <span class="flex items-center gap-2">
                                <IconByName :name="type.icon" class="size-4" />
                                {{ type.name }}
                            </span>
                        </SelectItem>
                    </SelectContent>
                </Select>
                <p
                    v-if="typeNow"
                    class="text-muted-foreground min-w-0 text-xs sm:flex-1"
                >
                    {{ typeNow.description }}
                </p>
            </div>

            <AppsEditor
                v-if="typeNow"
                :groups="typeNow.groups"
                :on="apps.on"
                :can-change="changesApps"
                @toggle="toggleApp"
            />
        </section>

        <section class="flex flex-col gap-4">
            <Heading
                variant="small"
                title="Members"
                description="Owners run the project, editors add and change what is in it, viewers look."
            />

            <Form
                novalidate
                v-if="settings.can.manage_members"
                v-bind="members.store.form(settings.ref_id)"
                :options="{ preserveScroll: true }"
                reset-on-success
                class="flex flex-col gap-2"
                data-test="add-member"
                v-slot="{ errors, processing }"
            >
                <div class="flex flex-col gap-2 sm:flex-row">
                    <Label for="member-email" class="sr-only">Email</Label>
                    <Input
                        id="member-email"
                        name="email"
                        type="email"
                        placeholder="Their email address"
                        required
                        class="flex-1"
                    />
                    <Label for="member-role" class="sr-only">Role</Label>
                    <Select name="role" default-value="editor">
                        <SelectTrigger
                            id="member-role"
                            class="w-full sm:w-36"
                            data-test="member-new-role"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem
                                v-for="role in roles"
                                :key="role.value"
                                :value="role.value"
                            >
                                {{ role.label }}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                    <Button :disabled="processing">Add</Button>
                </div>
                <InputError :message="errors.email ?? errors.role" />
                <p class="text-muted-foreground text-xs">
                    Someone with an account here is added at once; anyone else
                    gets an invitation, a link that joins them once they make
                    one.
                </p>
            </Form>

            <ProjectInvitations
                v-if="settings.can.manage_members"
                :project="settings.ref_id"
                :invitations="settings.invitations ?? []"
                :invite-workflow="settings.invite_workflow ?? null"
                :workflows="settings.workflows ?? []"
                :can-make="settings.can.apps === true"
            />

            <ul class="divide-border bg-card divide-y rounded-xl border">
                <li
                    v-for="member in settings.members"
                    :key="member.email"
                    class="flex items-center gap-3 px-4 py-3"
                >
                    <Avatar class="size-8">
                        <AvatarFallback class="text-xs">{{
                            getInitials(member.name)
                        }}</AvatarFallback>
                    </Avatar>
                    <div class="min-w-0 flex-1">
                        <p class="truncate text-sm font-medium">
                            {{ member.name }}
                            <span
                                v-if="member.is_me"
                                class="text-muted-foreground font-normal"
                                >(you)</span
                            >
                        </p>
                        <p class="text-muted-foreground truncate text-xs">
                            {{ member.email }}
                        </p>
                    </div>
                    <template v-if="settings.can.manage_members">
                        <Select
                            :model-value="member.role"
                            @update:model-value="
                                changeRole(member, String($event))
                            "
                        >
                            <SelectTrigger
                                size="sm"
                                class="w-28"
                                :aria-label="`${member.name}’s role`"
                                data-test="member-role"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem
                                    v-for="role in roles"
                                    :key="role.value"
                                    :value="role.value"
                                >
                                    {{ role.label }}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                        <Tip
                            v-if="!member.is_me"
                            :text="`Remove ${member.name}`"
                        >
                            <Button
                                variant="ghost"
                                size="icon"
                                class="size-8"
                                :aria-label="`Remove ${member.name}`"
                                data-test="remove-member"
                                @click="removing = member"
                            >
                                <UserMinus />
                            </Button>
                        </Tip>
                    </template>
                    <Badge v-else variant="secondary" class="capitalize">{{
                        member.role
                    }}</Badge>
                </li>
            </ul>
        </section>

        <section class="flex flex-col gap-4">
            <Heading
                variant="small"
                title="Connections"
                description="Models, bots and API keys the project's workflows use. They belong to the project, so nobody's own key pays for shared work."
            />
            <Link
                :href="connectionsIndex(settings.ref_id)"
                class="hover:bg-muted/50 flex items-center gap-3 rounded-xl border p-4 transition-colors"
                data-test="project-connections"
            >
                <span
                    class="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-lg"
                >
                    <Plug class="size-4.5" />
                </span>
                <span class="min-w-0 flex-1 text-sm">
                    <span class="block font-medium">Manage connections</span>
                    <span class="text-muted-foreground block text-xs"
                        >What the project connects to, and whether each
                        works.</span
                    >
                </span>
                <ChevronRight class="text-muted-foreground size-4" />
            </Link>
        </section>

        <section v-if="me" class="flex flex-col gap-4">
            <Heading
                variant="small"
                title="Leave project"
                description="You lose access to everything in it. What you made stays with the project."
            />
            <div
                class="flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
            >
                <p class="text-sm">
                    {{
                        me.role === 'owner'
                            ? 'If you are its only owner, make someone else an owner first.'
                            : 'Someone would have to add you again.'
                    }}
                </p>
                <Button
                    variant="outline"
                    data-test="leave-project"
                    @click="removing = me"
                >
                    <LogOut />
                    Leave project
                </Button>
            </div>
        </section>

        <section v-if="settings.can.delete" class="flex flex-col gap-4">
            <Heading
                variant="small"
                title="Delete project"
                description="Deletes every note, board, table and file in it, for everyone."
            />
            <div
                class="border-destructive/30 bg-destructive/5 flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
            >
                <p class="text-sm">This can’t be undone.</p>
                <Button
                    variant="destructive"
                    data-test="delete-project"
                    @click="deleteOpen = true"
                    >Delete project</Button
                >
            </div>
        </section>
    </div>

    <Dialog
        :open="removing !== null"
        @update:open="(open) => !open && (removing = null)"
    >
        <DialogContent class="sm:max-w-md">
            <DialogHeader>
                <DialogTitle>{{
                    removing?.is_me
                        ? `Leave “${settings.name}”?`
                        : `Remove ${removing?.name}?`
                }}</DialogTitle>
                <DialogDescription>
                    {{
                        removing?.is_me
                            ? 'You won’t see anything in the project until someone adds you again.'
                            : 'They won’t see anything in the project any more. What they made stays.'
                    }}
                </DialogDescription>
            </DialogHeader>
            <DialogFooter>
                <Button variant="secondary" @click="removing = null"
                    >Cancel</Button
                >
                <Button
                    variant="destructive"
                    data-test="confirm-remove"
                    @click="removeMember"
                    >{{ removing?.is_me ? 'Leave' : 'Remove' }}</Button
                >
            </DialogFooter>
        </DialogContent>
    </Dialog>

    <Dialog
        :open="askingType !== null"
        @update:open="$event || (askingType = null)"
    >
        <DialogContent class="sm:max-w-md" data-test="type-change-dialog">
            <DialogHeader>
                <DialogTitle>Make it {{ askingType?.name }}?</DialogTitle>
                <DialogDescription>
                    Its sidebar is grouped the {{ askingType?.name }} way.
                    Nothing on now is switched off.
                </DialogDescription>
            </DialogHeader>
            <p class="text-sm">
                A {{ askingType?.name }} project also starts with
                <span class="font-medium">{{
                    comingOn.map((key) => APPS[key].title).join(', ')
                }}</span
                >. Switch those on too?
            </p>
            <DialogFooter class="gap-2 sm:gap-2">
                <Button
                    variant="secondary"
                    data-test="type-change-only"
                    @click="changeType(false)"
                    >Just change the type</Button
                >
                <Button
                    data-test="type-change-switch-on"
                    @click="changeType(true)"
                    >Switch them on</Button
                >
            </DialogFooter>
        </DialogContent>
    </Dialog>

    <DeleteDialog
        v-model:open="deleteOpen"
        :name="settings.name"
        description="The project and every note, board, table and file in it will be deleted for good, for everyone in it."
        :busy="deleting"
        @confirm="remove"
    />
</template>
