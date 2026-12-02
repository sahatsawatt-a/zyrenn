<script setup lang="ts">
import { Head, Link, usePage } from '@inertiajs/vue3';
import {
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    List,
    LoaderCircle,
    Megaphone,
    Plus,
    Workflow,
} from '@lucide/vue';
import { useMediaQuery } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { Button } from '@/components/ui/button';
import { useSpaceChanges } from '@/composables/useSpaceChanges';
import {
    deletePost,
    makePost,
    movePost,
    publishPost,
    writePost,
} from '@/features/planner/api';
import PostSheet from '@/features/planner/PostSheet.vue';
import {
    ORDER,
    PLATFORMS,
    STATUSES,
    goingTo,
} from '@/features/planner/planner';
import type { Platform, Post, PostStatus } from '@/features/planner/planner';
import { usePostSaving } from '@/features/planner/usePostSaving';
import { canChange } from '@/lib/projects';
import { index as agentsIndex } from '@/routes/projects/agents';
import { show as workflowShow } from '@/routes/workflows';

// A project's content planner (#198): its posts on a month (a list on a
// phone), each opened beside it to write once and for each platform,
// approve and schedule. Each change is saved as it is made.

const props = defineProps<{
    posts: Post[];
    agents: { ref_id: string; name: string }[];
    // The project's workflow that puts its posts out, made for it
    publishing: {
        ref_id: string;
        title: string;
        enabled: boolean;
        // Each platform's account in "Publish the post", by name; none for a workflow made by hand
        accounts: Partial<Record<Platform, string | null>>;
    } | null;
}>();

// Platforms its workflow has no account for
const unaccounted = computed(() =>
    props.publishing
        ? ORDER.filter(
              (platform) =>
                  platform in props.publishing!.accounts &&
                  !props.publishing!.accounts[platform],
          )
        : [],
);

const page = usePage();
const project = computed(() => String(page.props.project?.ref_id ?? ''));
const editable = canChange();

// A copy of its own: props are Vue's, which structuredClone can't copy
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const posts = ref<Post[]>(copy(props.posts));

// Others' changes come in as the list is asked for again: the post being
// edited here keeps what is typed, and takes only what the server decides
watch(
    () => props.posts,
    (fresh) => {
        const mine = opened.value;
        posts.value = fresh.map((post) => {
            if (mine && post.ref_id === mine.ref_id) {
                return Object.assign(mine, {
                    status: post.status,
                    results: post.results,
                    updated_at: post.updated_at,
                });
            }

            return copy(post);
        });
    },
);
useSpaceChanges(['posts'], ['posts']);

const { saving, change, now } = usePostSaving(project.value);

// ------------------------------------------------------------ How to look
// A phone gets the list: a month of small squares is no use there
const wide = useMediaQuery('(min-width: 768px)');
const chosenView = ref<'month' | 'list' | null>(null);
const view = computed(
    () => chosenView.value ?? (wide.value ? 'month' : 'list'),
);

const VIEWS = [
    {
        value: 'month' as const,
        title: 'A month',
        icon: CalendarDays,
        test: 'planner-month',
    },
    {
        value: 'list' as const,
        title: 'A list',
        icon: List,
        test: 'planner-list',
    },
];

const shown = ref(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
const monthName = computed(() =>
    new Intl.DateTimeFormat(undefined, {
        month: 'long',
        year: 'numeric',
    }).format(shown.value),
);
const move = (by: number) =>
    (shown.value = new Date(
        shown.value.getFullYear(),
        shown.value.getMonth() + by,
        1,
    ));

const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

const byTime = (a: Post, b: Post) =>
    (a.at ?? '9999').localeCompare(b.at ?? '9999');

// Six weeks from the Monday on or before the first
const days = computed(() => {
    const first = new Date(shown.value);
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));

    return Array.from({ length: 42 }, (_, at) => {
        const date = new Date(start);
        date.setDate(start.getDate() + at);

        return {
            date,
            inMonth: date.getMonth() === first.getMonth(),
            today: sameDay(date, new Date()),
            posts: posts.value
                .filter((post) => post.at && sameDay(new Date(post.at), date))
                .sort(byTime),
        };
    });
});

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const ordered = computed(() => [...posts.value].sort(byTime));

const time = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
});
const when = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
});

const titleOf = (post: Post) =>
    post.title.trim() || post.text.trim().slice(0, 40) || 'Untitled post';

// ---------------------------------------------------------- One post open
const openId = ref<string | null>(null);
const opened = computed(
    () => posts.value.find((post) => post.ref_id === openId.value) ?? null,
);

// Opened from elsewhere with one in mind (a graphic sent here): ?post=<ref>
const asked =
    typeof window === 'undefined'
        ? null
        : new URLSearchParams(window.location.search).get('post');

if (asked && posts.value.some((post) => post.ref_id === asked)) {
    openId.value = asked;
}

// Left: what was still waiting is saved now
watch(openId, (_, before) => {
    const left = posts.value.find((post) => post.ref_id === before);

    if (left) {
        void now(left);
    }
});

const making = ref(false);

async function start(on: Date = new Date()) {
    const at = new Date(on);
    at.setHours(10, 0, 0, 0);

    // A day already past: tomorrow at ten
    if (at.getTime() < Date.now()) {
        at.setTime(Date.now() + 86_400_000);
        at.setHours(10, 0, 0, 0);
    }

    making.value = true;

    try {
        const { post } = await makePost(project.value, at.toISOString());
        posts.value.push(post);
        openId.value = post.ref_id;
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        making.value = false;
    }
}

async function moveTo(post: Post, status: PostStatus) {
    await now(post);

    try {
        const { post: kept } = await movePost(
            project.value,
            post.ref_id,
            status,
        );
        post.status = kept.status;
        toast.success(`${titleOf(post)}: ${STATUSES[kept.status].label}.`);
    } catch (error) {
        toast.error((error as Error).message);
    }
}

// Out now, or again where it failed: how each platform took it comes in live
async function publish(post: Post) {
    await now(post);

    try {
        const { post: kept } = await publishPost(project.value, post.ref_id);
        post.status = kept.status;
        post.results = kept.results;
        toast.success(
            kept.status === 'failed'
                ? `${titleOf(post)}: it didn't go out.`
                : `${titleOf(post)}: going out.`,
        );
    } catch (error) {
        toast.error((error as Error).message);
    }
}

// Each platform's version written by an agent, put in to read and change:
// saved as anything typed there is
const writing = ref(false);

async function write(post: Post, agent: string) {
    await now(post);
    writing.value = true;

    try {
        const { versions, agent: name } = await writePost(
            project.value,
            post.ref_id,
            agent,
        );
        const written = Object.entries(versions) as [Platform, string][];

        for (const [platform, text] of written) {
            post.versions[platform] = { ...post.versions[platform], text };
        }

        change(post, {
            versions: Object.fromEntries(
                written.map(([platform, text]) => [platform, { text }]),
            ),
        });
        toast.success(
            `${name} wrote ${written.length === 1 ? 'its version' : `${written.length} versions`}: read each before approving.`,
        );
    } catch (error) {
        toast.error((error as Error).message);
    } finally {
        writing.value = false;
    }
}

const deleting = ref(false);

async function remove() {
    const post = opened.value;

    if (!post) {
        return;
    }

    try {
        await deletePost(project.value, post.ref_id);
        deleting.value = false;
        openId.value = null;
        posts.value = posts.value.filter((one) => one.ref_id !== post.ref_id);
    } catch (error) {
        toast.error((error as Error).message);
    }
}
</script>

<template>
    <Head title="Planner" />

    <div class="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
        <PageHeader
            :icon="Megaphone"
            title="Planner"
            description="Posts for social media planned on a calendar, one version for each platform, approved, then published by the project's workflow."
        >
            <span
                v-if="saving"
                class="text-muted-foreground flex items-center gap-1 text-xs"
                data-test="planner-saving"
            >
                <LoaderCircle class="size-3 animate-spin" /> Saving…
            </span>
            <Button
                v-if="editable"
                :disabled="making"
                data-test="planner-new"
                @click="start()"
            >
                <Plus /> New post
            </Button>
        </PageHeader>

        <!-- What puts its posts out -->
        <p
            v-if="publishing"
            class="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
            data-test="planner-publishing"
        >
            <Workflow class="size-3.5" />
            Posts go out through
            <Link
                :href="workflowShow(publishing.ref_id).url"
                class="text-foreground font-medium underline-offset-2 hover:underline"
                >{{ publishing.title }}</Link
            >
            <span
                v-if="!publishing.enabled"
                class="text-destructive font-medium"
                data-test="planner-publishing-off"
                >· switched off</span
            >
            <span
                v-else-if="unaccounted.length"
                class="text-amber-700 dark:text-amber-400"
                data-test="planner-publishing-unaccounted"
                >· no account chosen for
                {{
                    unaccounted
                        .map((platform) => PLATFORMS[platform].label)
                        .join(', ')
                }}</span
            >
        </p>

        <div class="flex flex-wrap items-center gap-2">
            <template v-if="view === 'month'">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="The month before"
                    @click="move(-1)"
                >
                    <ChevronLeft />
                </Button>
                <h2
                    class="min-w-36 text-center font-medium"
                    data-test="planner-month-name"
                >
                    {{ monthName }}
                </h2>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="The month after"
                    @click="move(1)"
                >
                    <ChevronRight />
                </Button>
            </template>
            <div class="ml-auto">
                <SegmentTabs
                    :model-value="view"
                    :options="VIEWS"
                    label="View"
                    @update:model-value="chosenView = $event"
                />
            </div>
        </div>

        <!-- A month -->
        <div
            v-if="view === 'month'"
            class="overflow-hidden rounded-xl border"
            data-test="planner-calendar"
        >
            <div
                class="bg-muted/40 grid grid-cols-7 border-b text-center text-xs font-medium"
            >
                <span
                    v-for="weekday in WEEKDAYS"
                    :key="weekday"
                    class="py-1.5"
                    >{{ weekday }}</span
                >
            </div>
            <div class="grid grid-cols-7">
                <div
                    v-for="cell in days"
                    :key="cell.date.toISOString()"
                    class="group relative min-h-28 border-r border-b p-1.5 [&:nth-child(7n)]:border-r-0"
                    :class="{
                        'bg-muted/30 text-muted-foreground': !cell.inMonth,
                    }"
                >
                    <div class="mb-1 flex items-center justify-between">
                        <span
                            class="flex size-6 items-center justify-center rounded-full text-xs"
                            :class="{
                                'bg-primary text-primary-foreground font-semibold':
                                    cell.today,
                            }"
                            >{{ cell.date.getDate() }}</span
                        >
                        <button
                            v-if="editable"
                            type="button"
                            class="text-muted-foreground hover:text-foreground rounded p-0.5 opacity-0 group-hover:opacity-100 focus:opacity-100"
                            :aria-label="`A post on ${cell.date.toDateString()}`"
                            data-test="planner-day-new"
                            @click="start(cell.date)"
                        >
                            <Plus class="size-3.5" />
                        </button>
                    </div>
                    <button
                        v-for="post in cell.posts"
                        :key="post.ref_id"
                        type="button"
                        class="mb-1 flex w-full flex-col gap-0.5 rounded-md px-1.5 py-1 text-left text-[11px] leading-tight"
                        :class="STATUSES[post.status].tone"
                        data-test="planner-chip"
                        @click="openId = post.ref_id"
                    >
                        <span class="truncate font-medium"
                            >{{ time.format(new Date(post.at!)) }} ·
                            {{ titleOf(post) }}</span
                        >
                        <span class="flex gap-0.5">
                            <span
                                v-for="platform in goingTo(post)"
                                :key="platform"
                                class="size-1.5 rounded-full"
                                :class="PLATFORMS[platform].tone"
                                :title="PLATFORMS[platform].label"
                            />
                        </span>
                    </button>
                </div>
            </div>
        </div>

        <!-- A list -->
        <template v-else>
            <p
                v-if="!ordered.length"
                class="text-muted-foreground rounded-xl border border-dashed px-4 py-8 text-center text-sm"
            >
                No posts yet.
            </p>
            <ul
                v-else
                class="divide-y rounded-xl border"
                data-test="planner-agenda"
            >
                <li v-for="post in ordered" :key="post.ref_id">
                    <button
                        type="button"
                        class="hover:bg-accent/50 flex w-full items-center gap-3 px-4 py-3 text-left"
                        data-test="planner-row"
                        @click="openId = post.ref_id"
                    >
                        <img
                            v-if="post.pictures[0]"
                            :src="post.pictures[0].src"
                            alt=""
                            class="size-10 shrink-0 rounded-md object-cover"
                        />
                        <span
                            v-else
                            class="bg-muted size-10 shrink-0 rounded-md"
                        />
                        <span class="min-w-0 flex-1">
                            <span class="block truncate font-medium">{{
                                titleOf(post)
                            }}</span>
                            <span
                                class="text-muted-foreground block truncate text-xs"
                            >
                                {{
                                    post.at
                                        ? when.format(new Date(post.at))
                                        : 'No time yet'
                                }}
                                ·
                                {{
                                    goingTo(post)
                                        .map(
                                            (platform) =>
                                                PLATFORMS[platform].label,
                                        )
                                        .join(', ') || 'nowhere yet'
                                }}
                            </span>
                        </span>
                        <span
                            class="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium"
                            :class="STATUSES[post.status].tone"
                            >{{ STATUSES[post.status].label }}</span
                        >
                    </button>
                </li>
            </ul>
        </template>

        <PostSheet
            v-if="opened"
            :open="openId !== null"
            :post="opened"
            :editable="editable"
            :agents="agents"
            :writing="writing"
            :agents-href="agentsIndex(project).url"
            @update:open="$event || (openId = null)"
            @change="change(opened, $event)"
            @move="moveTo(opened, $event)"
            @publish="publish(opened)"
            @write="write(opened, $event)"
            @delete="deleting = true"
        />

        <DeleteDialog
            v-if="opened"
            v-model:open="deleting"
            :name="titleOf(opened)"
            description="The post is deleted for everyone in the project. Anything it already put out stays on its platforms."
            @confirm="remove"
        />
    </div>
</template>
