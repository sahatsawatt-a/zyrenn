<script setup lang="ts">
import { Head, Link } from '@inertiajs/vue3';
import { ArrowLeft, LogIn } from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ExerciseRunner from '@/features/exercises/components/ExerciseRunner.vue';
import { nameGuest, throughShare } from '@/features/exercises/lib/exercises';
import type { Doing, Who } from '@/features/exercises/lib/exercises';
import PublicLayout from '@/layouts/PublicLayout.vue';
import sharedRoutes from '@/routes/exercises/public';

// An exercise done through its public link, by anyone who has it. They say
// who they are first -- a name, as a guest, or signed in -- so their tries
// are kept and its owners see them; signed in already, they are themselves.
// A guest's browser keeps who they are (a cookie the server set), so here
// again they come back to their tries and their best.
const props = defineProps<{
    token: string;
    title: string;
    doing: Doing;
    who: Who | null;
    // Reached through a shared folder: where to go back to
    folder: { title: string; url: string } | null;
}>();

const who = ref<Who | null>(props.who);
const doing = ref<Doing>(props.doing);
const doer = computed(() => throughShare(props.token));

const name = ref('');
const busy = ref(false);
const named = computed(() => name.value.trim() !== '');

const start = async () => {
    if (!named.value || busy.value) return;

    busy.value = true;

    try {
        const answer = await nameGuest(props.token, name.value.trim());
        who.value = answer.who;
        doing.value = answer.doing;
    } catch (thrown) {
        toast.error(
            thrown instanceof Error
                ? thrown.message
                : 'That didn’t go through.',
        );
    } finally {
        busy.value = false;
    }
};
</script>

<template>
    <Head :title="title || 'Exercise'">
        <meta name="robots" content="noindex, nofollow" />
    </Head>

    <PublicLayout>
        <main
            class="mx-auto grid w-full max-w-3xl flex-1 content-start gap-4 px-4 py-6 sm:py-10"
            data-test="shared-exercise"
        >
            <Link
                v-if="folder"
                :href="folder.url"
                class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
                data-test="shared-exercise-back"
            >
                <ArrowLeft class="size-3.5" /> {{ folder.title }}
            </Link>
            <h1 class="text-xl font-semibold break-words sm:text-2xl">
                {{ title || 'Exercise' }}
            </h1>

            <!-- Who is doing it, before anything is kept -->
            <form
                v-if="!who"
                class="bg-card grid gap-3 rounded-xl border p-4 sm:p-5"
                data-test="shared-exercise-who"
                @submit.prevent="start"
            >
                <div class="grid gap-1">
                    <label for="guest-name" class="text-sm font-medium"
                        >Your name</label
                    >
                    <p class="text-muted-foreground text-xs">
                        Kept with your score, for whoever set the exercise.
                    </p>
                </div>
                <div class="flex flex-wrap gap-2">
                    <Input
                        id="guest-name"
                        v-model="name"
                        maxlength="80"
                        autocomplete="name"
                        placeholder="Your name"
                        class="min-w-0 flex-1 basis-48"
                        data-test="shared-exercise-name"
                    />
                    <Button
                        type="submit"
                        :disabled="!named || busy"
                        data-test="shared-exercise-start"
                    >
                        Start
                    </Button>
                </div>
                <p class="text-muted-foreground text-sm">
                    Have an account?
                    <a
                        :href="sharedRoutes.signIn.url(token)"
                        class="text-foreground inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
                        data-test="shared-exercise-sign-in"
                        ><LogIn class="size-3.5" /> Sign in</a
                    >
                    and your tries are kept as yours.
                </p>
            </form>

            <template v-else>
                <p
                    class="text-muted-foreground text-sm"
                    data-test="shared-exercise-as"
                >
                    Doing it as
                    <b class="text-foreground">{{ who.name }}</b
                    ><template v-if="who.guest"> (guest)</template>
                </p>
                <ExerciseRunner
                    :doing="doing"
                    :doer="doer"
                    :titled="false"
                    @reloaded="doing = $event"
                />
            </template>
        </main>
    </PublicLayout>
</template>
