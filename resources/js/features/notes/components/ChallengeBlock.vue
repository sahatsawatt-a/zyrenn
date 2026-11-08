<script setup lang="ts">
import { NodeViewWrapper } from '@tiptap/vue-3';
import type { NodeViewProps } from '@tiptap/vue-3';
import { Pencil, Trophy } from '@lucide/vue';
import { computed, defineAsyncComponent, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { caretAfterBlock } from '@/features/notes/lib/links';
import {
    challengeOf,
    readChallengeFence,
    writeChallengeFence,
} from '@/features/notes/lib/challenge';
import type { ChallengeFence } from '@/features/notes/lib/challenge';
import { CHALLENGES } from '@/features/robots/challenges';

// The 3D and the physics load only with a challenge to show
const ChallengeView = defineAsyncComponent(
    () => import('@/features/robots/components/ChallengeView.vue'),
);

// A robot challenge in a lesson (#165): the task, the blocks it allows, and
// Run, judged by the physics -- a try, kept nowhere (an exercise keeps tries
// and marks). Kept as a ```challenge fence, so the Markdown says which.
const props = defineProps<NodeViewProps>();

const fence = computed(() => readChallengeFence(props.node.textContent));
const challenge = computed(() =>
    fence.value ? challengeOf(fence.value) : null,
);
const editable = computed(() => props.editor.isEditable);
const editing = ref(false);

const write = (next: Partial<ChallengeFence>) => {
    const from = props.getPos();

    if (typeof from !== 'number') {
        return;
    }

    props.editor
        .chain()
        .focus()
        .insertContentAt(
            { from: from + 1, to: from + props.node.nodeSize - 1 },
            writeChallengeFence({ ...fence.value, ...next }),
        )
        .run();
    caretAfterBlock(props.editor, from);
};

// The form's fields, filled from the fence when it opens
const draft = ref({ title: '', task: '', seconds: '', within: '' });
const openForm = () => {
    draft.value = {
        title: fence.value?.title ?? '',
        task: fence.value?.task ?? '',
        seconds: fence.value?.seconds?.toString() ?? '',
        within: fence.value?.within?.toString() ?? '',
    };
    editing.value = true;
};
const keep = () => {
    write({
        title: draft.value.title.trim(),
        task: draft.value.task.trim(),
        seconds: draft.value.seconds.trim()
            ? Number(draft.value.seconds)
            : null,
        within: draft.value.within.trim() ? Number(draft.value.within) : null,
    });
    editing.value = false;
};
</script>

<template>
    <NodeViewWrapper
        class="challenge-block not-prose my-3 rounded-lg border p-3"
        contenteditable="false"
        data-test="challenge-block"
    >
        <!-- None chosen yet: which -->
        <div v-if="!challenge" class="space-y-2">
            <p class="flex items-center gap-2 text-sm font-medium">
                <Trophy class="size-4" /> A robot challenge
            </p>
            <p v-if="!editable" class="text-muted-foreground text-sm">
                No challenge chosen.
            </p>
            <div v-else class="flex flex-wrap gap-2">
                <Button
                    v-for="each in CHALLENGES"
                    :key="each.key"
                    size="sm"
                    variant="outline"
                    :data-test="`challenge-pick-${each.key}`"
                    @click="write({ from: each.key })"
                >
                    {{ each.title }}
                </Button>
            </div>
        </div>

        <template v-else>
            <div class="mb-2 flex items-center gap-2">
                <Trophy class="size-4 shrink-0" />
                <p class="min-w-0 flex-1 truncate text-sm font-medium">
                    {{ challenge.title }}
                </p>
                <Button
                    v-if="editable"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Change the challenge"
                    data-test="challenge-edit"
                    @click="editing ? (editing = false) : openForm()"
                >
                    <Pencil />
                </Button>
            </div>

            <form
                v-if="editing"
                class="bg-muted/40 mb-3 grid gap-2 rounded-md p-2 text-sm sm:grid-cols-2"
                @submit.prevent="keep"
            >
                <label class="grid gap-1">
                    <span class="text-muted-foreground text-xs">Title</span>
                    <Input
                        v-model="draft.title"
                        :placeholder="
                            CHALLENGES.find((each) => each.key === fence!.from)
                                ?.title
                        "
                    />
                </label>
                <label class="grid gap-1">
                    <span class="text-muted-foreground text-xs"
                        >Seconds it has</span
                    >
                    <Input
                        v-model="draft.seconds"
                        inputmode="numeric"
                        :placeholder="
                            String(
                                CHALLENGES.find(
                                    (each) => each.key === fence!.from,
                                )?.seconds,
                            )
                        "
                    />
                </label>
                <label class="grid gap-1 sm:col-span-2">
                    <span class="text-muted-foreground text-xs"
                        >What to do</span
                    >
                    <Input
                        v-model="draft.task"
                        :placeholder="
                            CHALLENGES.find((each) => each.key === fence!.from)
                                ?.task
                        "
                    />
                </label>
                <label v-if="challenge.goal.kind === 'stop'" class="grid gap-1">
                    <span class="text-muted-foreground text-xs"
                        >Stop within (cm)</span
                    >
                    <Input
                        v-model="draft.within"
                        inputmode="numeric"
                        placeholder="5"
                    />
                </label>
                <div class="flex items-end gap-2 sm:col-span-2">
                    <Button type="submit" size="sm">Keep</Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        @click="editing = false"
                        >Cancel</Button
                    >
                </div>
            </form>

            <ChallengeView
                :key="props.node.textContent"
                :challenge="challenge"
            />
        </template>
    </NodeViewWrapper>
</template>
