<script setup lang="ts">
import { Head, Link } from '@inertiajs/vue3';
import { ClipboardCheck } from '@lucide/vue';
import { computed } from 'vue';
import PublicLayout from '@/layouts/PublicLayout.vue';

// A folder of exercises shared by one link, for anyone who has it: what it
// holds, each opening to do as a shared exercise. They say who they are on
// the first one; their browser keeps it for the rest.
const props = defineProps<{
    title: string;
    exercises: {
        title: string;
        questions: number;
        path: string | null;
        url: string;
    }[];
}>();

// In the order given, under the folder inside this one each is in
const groups = computed(() => {
    const byPath = new Map<string | null, typeof props.exercises>();

    for (const exercise of props.exercises) {
        byPath.set(exercise.path, [
            ...(byPath.get(exercise.path) ?? []),
            exercise,
        ]);
    }

    return [...byPath.entries()].map(([path, exercises]) => ({
        path,
        exercises,
    }));
});
</script>

<template>
    <Head :title="title">
        <meta name="robots" content="noindex, nofollow" />
    </Head>

    <PublicLayout>
        <main
            class="mx-auto grid w-full max-w-3xl flex-1 content-start gap-4 px-4 py-6 sm:py-10"
            data-test="shared-folder"
        >
            <h1 class="text-xl font-semibold break-words sm:text-2xl">
                {{ title }}
            </h1>

            <p
                v-if="!exercises.length"
                class="text-muted-foreground text-sm"
                data-test="shared-folder-empty"
            >
                There are no exercises here yet.
            </p>

            <section
                v-for="group in groups"
                :key="group.path ?? ''"
                class="grid gap-2"
            >
                <h2 v-if="group.path" class="text-sm font-medium break-words">
                    {{ group.path }}
                </h2>
                <Link
                    v-for="exercise in group.exercises"
                    :key="exercise.url"
                    :href="exercise.url"
                    class="bg-card hover:bg-accent flex items-center gap-3 rounded-xl border p-3 sm:p-4"
                    data-test="shared-folder-exercise"
                >
                    <ClipboardCheck
                        class="text-muted-foreground size-4 shrink-0"
                    />
                    <span class="min-w-0 flex-1 break-words">
                        {{ exercise.title || 'Exercise' }}
                    </span>
                    <span class="text-muted-foreground shrink-0 text-xs">
                        {{ exercise.questions }}
                        {{
                            exercise.questions === 1 ? 'question' : 'questions'
                        }}
                    </span>
                </Link>
            </section>
        </main>
    </PublicLayout>
</template>
