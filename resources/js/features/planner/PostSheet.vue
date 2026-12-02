<script setup lang="ts">
import {
    Check,
    CircleAlert,
    CircleCheck,
    ExternalLink,
    ImagePlus,
    LoaderCircle,
    RotateCw,
    Send,
    Sparkles,
    Trash2,
    Undo2,
    Workflow,
    X,
} from '@lucide/vue';
import { computed, ref } from 'vue';
import DateTimeField from '@/components/common/DateTimeField.vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import MediaPickerDialog from '@/components/media/MediaPickerDialog.vue';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import {
    MOST_PICTURES,
    ORDER,
    PLATFORMS,
    STATUSES,
    goingTo,
    lengthOf,
    out,
    problemsOf,
    ready,
    wordsFor,
} from '@/features/planner/planner';
import type {
    Platform,
    Post,
    PostChanges,
    PostStatus,
} from '@/features/planner/planner';

// One post, opened beside the calendar: what it says, its pictures, a version
// for each platform it goes to -- each checked against what that platform
// takes -- and when it goes. Each change is told to the page, which saves it.

const open = defineModel<boolean>('open', { required: true });

const props = defineProps<{
    post: Post;
    editable: boolean;
    // The project's agents, one of which can write each platform's version
    agents: { ref_id: string; name: string }[];
    writing: boolean;
    agentsHref: string;
}>();

const emit = defineEmits<{
    change: [changes: PostChanges];
    move: [status: PostStatus];
    publish: [];
    write: [agent: string];
    delete: [];
}>();

const on = ref<Platform>('facebook');

const TABS = computed(() =>
    ORDER.map((platform) => ({
        value: platform,
        label: PLATFORMS[platform].label,
        // How many things stand in its way, said beside its name
        count: problemsOf(props.post, platform).length || undefined,
        test: `planner-tab-${platform}`,
    })),
);

// Going out, or gone: kept as it went
const locked = computed(() => !props.editable || out(props.post));

// How it went on each platform it was handed to, in the platforms' order
const results = computed(() =>
    ORDER.flatMap((platform) => {
        const result = props.post.results[platform];

        return result ? [{ platform, ...result }] : [];
    }),
);

const set = <K extends keyof PostChanges>(key: K, value: PostChanges[K]) => {
    // The page's copy changes at once; the server's a moment later
    Object.assign(props.post, { [key]: value });
    emit('change', { [key]: value });
};

const setVersion = (
    platform: Platform,
    part: 'on' | 'text',
    value: boolean | string,
) => {
    props.post.versions[platform] = {
        ...props.post.versions[platform],
        [part]: value,
    };
    emit('change', { versions: { [platform]: { [part]: value } } });
};

// The date field wants the time as it is here, not in UTC
const local = computed(() => {
    if (!props.post.at) {
        return '';
    }

    const at = new Date(props.post.at);
    const pad = (n: number) => String(n).padStart(2, '0');

    return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
});

const picking = ref(false);
// Up to as many as any platform takes; past that, the rest are left out
const pictured = (picked: { src: string; name?: string }[]) =>
    set(
        'pictures',
        [
            ...props.post.pictures,
            ...picked.map((one) => ({ src: one.src, name: one.name ?? '' })),
        ].slice(0, MOST_PICTURES),
    );
const unpicture = (at: number) =>
    set(
        'pictures',
        props.post.pictures.filter((_, index) => index !== at),
    );
</script>

<template>
    <Sheet v-model:open="open">
        <SheetContent
            class="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-xl"
            data-test="planner-post"
        >
            <SheetHeader class="border-b px-5 py-4 text-left">
                <SheetTitle class="flex items-center gap-2">
                    <Input
                        :model-value="post.title"
                        class="h-8 border-transparent px-1 text-base font-semibold shadow-none"
                        placeholder="What it is, for you"
                        aria-label="What it is"
                        data-test="planner-title"
                        :disabled="locked"
                        @update:model-value="set('title', String($event))"
                    />
                    <span
                        class="shrink-0 rounded-full px-2 py-0.5 text-xs font-medium"
                        :class="STATUSES[post.status].tone"
                        data-test="planner-status"
                        >{{ STATUSES[post.status].label }}</span
                    >
                </SheetTitle>
                <SheetDescription>
                    Written once, with a version for each platform it goes to.
                    Approved, then scheduled or published now: the project's own
                    workflow puts it out.
                </SheetDescription>
            </SheetHeader>

            <div class="space-y-6 px-5 py-5">
                <!-- What it says, and its pictures -->
                <section class="grid gap-2">
                    <Label for="planner-text">What it says</Label>
                    <textarea
                        id="planner-text"
                        :value="post.text"
                        rows="4"
                        class="border-input focus-visible:ring-ring/50 rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-[3px] disabled:opacity-60"
                        placeholder="Written once; each platform can have its own below"
                        data-test="planner-text"
                        :disabled="locked"
                        @input="
                            set(
                                'text',
                                ($event.target as HTMLTextAreaElement).value,
                            )
                        "
                    />
                    <div class="flex flex-wrap gap-2">
                        <figure
                            v-for="(picture, at) in post.pictures"
                            :key="`${at}-${picture.src}`"
                            class="relative size-20 overflow-hidden rounded-lg border"
                            data-test="planner-picture"
                        >
                            <img
                                :src="picture.src"
                                :alt="picture.name"
                                class="size-full object-cover"
                            />
                            <button
                                v-if="!locked"
                                type="button"
                                class="bg-background/80 absolute top-1 right-1 rounded-full p-0.5"
                                :aria-label="`Take ${picture.name || 'it'} off`"
                                @click="unpicture(at)"
                            >
                                <X class="size-3" />
                            </button>
                        </figure>
                        <button
                            v-if="
                                !locked && post.pictures.length < MOST_PICTURES
                            "
                            type="button"
                            class="text-muted-foreground hover:bg-accent flex size-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-[11px]"
                            data-test="planner-add-picture"
                            @click="picking = true"
                        >
                            <ImagePlus class="size-4" />
                            {{ post.pictures.length ? 'More' : 'Pictures' }}
                        </button>
                    </div>
                    <p
                        v-if="post.pictures.length > 1"
                        class="text-muted-foreground text-xs"
                        data-test="planner-pictures-said"
                    >
                        {{ post.pictures.length }} pictures go together, in this
                        order: a carousel on Instagram and Threads, an album on
                        Facebook and LinkedIn. Facebook and Instagram take up to
                        10, Threads and LinkedIn up to 20.
                    </p>
                </section>

                <!-- A version for each platform -->
                <section class="grid gap-3">
                    <div class="flex flex-wrap items-center gap-2">
                        <Label class="mr-auto">On each platform</Label>
                        <template v-if="!locked">
                            <Button
                                v-if="agents.length === 1"
                                variant="outline"
                                size="sm"
                                :disabled="writing || !goingTo(post).length"
                                data-test="planner-write"
                                @click="emit('write', agents[0].ref_id)"
                            >
                                <LoaderCircle
                                    v-if="writing"
                                    class="animate-spin"
                                />
                                <Sparkles v-else />
                                Write them with {{ agents[0].name }}
                            </Button>
                            <DropdownMenu v-else-if="agents.length">
                                <DropdownMenuTrigger as-child>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        :disabled="
                                            writing || !goingTo(post).length
                                        "
                                        data-test="planner-write"
                                    >
                                        <LoaderCircle
                                            v-if="writing"
                                            class="animate-spin"
                                        />
                                        <Sparkles v-else />
                                        Write them with an agent
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem
                                        v-for="agent in agents"
                                        :key="agent.ref_id"
                                        @select="emit('write', agent.ref_id)"
                                    >
                                        {{ agent.name }}
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                            <a
                                v-else
                                :href="agentsHref"
                                class="text-muted-foreground hover:text-foreground text-xs underline-offset-2 hover:underline"
                                >An agent can write them: make a “Social media
                                writer”</a
                            >
                        </template>
                    </div>
                    <div class="max-w-full overflow-x-auto">
                        <SegmentTabs
                            v-model="on"
                            :options="TABS"
                            label="Platform"
                        />
                    </div>
                    <div
                        class="grid gap-2 rounded-xl border p-3"
                        :data-test="`planner-version-${on}`"
                    >
                        <label class="flex items-center gap-2 text-sm">
                            <Switch
                                :model-value="post.versions[on].on"
                                :disabled="locked"
                                :data-test="`planner-on-${on}`"
                                @update:model-value="
                                    setVersion(on, 'on', Boolean($event))
                                "
                            />
                            Goes to {{ PLATFORMS[on].label }}
                        </label>
                        <template v-if="post.versions[on].on">
                            <textarea
                                :value="post.versions[on].text"
                                rows="4"
                                class="border-input focus-visible:ring-ring/50 rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-[3px] disabled:opacity-60"
                                :placeholder="
                                    post.text ||
                                    'Its own words; left empty, what it says above'
                                "
                                :disabled="locked"
                                :data-test="`planner-words-${on}`"
                                @input="
                                    setVersion(
                                        on,
                                        'text',
                                        ($event.target as HTMLTextAreaElement)
                                            .value,
                                    )
                                "
                            />
                            <p
                                class="text-right text-[11px] tabular-nums"
                                :class="
                                    lengthOf(wordsFor(post, on)) >
                                    PLATFORMS[on].most
                                        ? 'text-destructive'
                                        : 'text-muted-foreground'
                                "
                            >
                                {{
                                    lengthOf(wordsFor(post, on)).toLocaleString(
                                        'en-US',
                                    )
                                }}
                                /
                                {{ PLATFORMS[on].most.toLocaleString('en-US') }}
                            </p>
                            <p
                                v-for="problem in problemsOf(post, on)"
                                :key="problem"
                                class="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400"
                                data-test="planner-problem"
                            >
                                <CircleAlert class="mt-px size-3.5 shrink-0" />
                                {{ problem }}
                            </p>
                        </template>
                    </div>
                </section>

                <!-- When, and who has said yes -->
                <section class="grid gap-2">
                    <Label for="planner-when">When it goes</Label>
                    <DateTimeField
                        id="planner-when"
                        kind="datetime"
                        label="When it goes"
                        :minute-step="15"
                        :model-value="local"
                        :disabled="locked"
                        data-test="planner-when"
                        @update:model-value="
                            set(
                                'at',
                                $event ? new Date($event).toISOString() : null,
                            )
                        "
                    />
                    <div
                        v-if="
                            editable &&
                            post.status !== 'publishing' &&
                            post.status !== 'posted'
                        "
                        class="flex flex-wrap gap-2 pt-1"
                    >
                        <Button
                            v-if="post.status === 'draft'"
                            variant="outline"
                            :disabled="!ready(post)"
                            data-test="planner-approve"
                            @click="emit('move', 'approved')"
                        >
                            <Check /> Approve
                        </Button>
                        <Button
                            v-if="post.status === 'approved'"
                            variant="outline"
                            data-test="planner-schedule"
                            @click="emit('move', 'scheduled')"
                        >
                            <Workflow /> Schedule
                        </Button>
                        <Button
                            v-if="
                                ['approved', 'scheduled'].includes(post.status)
                            "
                            variant="outline"
                            data-test="planner-publish"
                            @click="emit('publish')"
                        >
                            <Send /> Publish now
                        </Button>
                        <Button
                            v-if="post.status === 'failed'"
                            variant="outline"
                            :disabled="!ready(post)"
                            data-test="planner-again"
                            @click="emit('publish')"
                        >
                            <RotateCw /> Try again where it failed
                        </Button>
                        <Button
                            v-if="
                                ['approved', 'scheduled', 'failed'].includes(
                                    post.status,
                                )
                            "
                            variant="ghost"
                            data-test="planner-unapprove"
                            @click="emit('move', 'draft')"
                        >
                            <Undo2 /> Back to a draft
                        </Button>
                        <p
                            v-if="post.status === 'draft' && !ready(post)"
                            class="text-muted-foreground self-center text-xs"
                        >
                            {{
                                goingTo(post).length
                                    ? 'Mend what each platform’s tab says first.'
                                    : 'Turn on a platform for it to go to.'
                            }}
                        </p>
                    </div>
                </section>

                <!-- How it went, as the workflow said -->
                <section
                    v-if="results.length"
                    class="grid gap-2"
                    data-test="planner-results"
                >
                    <Label>How it went</Label>
                    <ul class="divide-y rounded-xl border text-sm">
                        <li
                            v-for="result in results"
                            :key="result.platform"
                            class="flex items-start gap-2 px-3 py-2"
                            :data-test="`planner-result-${result.platform}`"
                            :data-state="result.state"
                        >
                            <LoaderCircle
                                v-if="result.state === 'going'"
                                class="text-muted-foreground mt-0.5 size-4 shrink-0 animate-spin"
                            />
                            <CircleCheck
                                v-else-if="result.state === 'posted'"
                                class="mt-0.5 size-4 shrink-0 text-emerald-600"
                            />
                            <CircleAlert
                                v-else
                                class="text-destructive mt-0.5 size-4 shrink-0"
                            />
                            <span class="min-w-0 flex-1">
                                <span class="font-medium">{{
                                    PLATFORMS[result.platform].label
                                }}</span>
                                <span class="text-muted-foreground">
                                    ·
                                    {{
                                        result.state === 'going'
                                            ? 'going out…'
                                            : result.state === 'posted'
                                              ? 'posted'
                                              : 'not posted'
                                    }}</span
                                >
                                <span
                                    v-if="result.error"
                                    class="text-destructive block text-xs break-words"
                                    >{{ result.error }}</span
                                >
                            </span>
                            <a
                                v-if="result.url"
                                :href="result.url"
                                target="_blank"
                                rel="noopener"
                                class="text-primary flex shrink-0 items-center gap-1 text-xs hover:underline"
                            >
                                See it <ExternalLink class="size-3" />
                            </a>
                        </li>
                    </ul>
                </section>

                <div
                    v-if="editable && post.status !== 'publishing'"
                    class="border-t pt-4"
                >
                    <Button
                        variant="ghost"
                        size="sm"
                        class="text-destructive"
                        data-test="planner-delete"
                        @click="emit('delete')"
                    >
                        <Trash2 /> Delete this post
                    </Button>
                </div>
            </div>
        </SheetContent>
    </Sheet>

    <!-- Always there: it starts its work when it is opened -->
    <MediaPickerDialog
        v-model:open="picking"
        kind="image"
        destination="the post"
        @insert="pictured"
    />
</template>
