<script setup lang="ts">
import { Head, Link, router, setLayoutProps, usePage } from '@inertiajs/vue3';
import { Pencil, Plus, RadioTower, Trash2 } from '@lucide/vue';
import { computed, ref, watchEffect } from 'vue';
import DeleteDialog from '@/components/common/DeleteDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import NameDialog from '@/components/common/NameDialog.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { oneLine, seenLabel } from '@/features/things/things';
import { useThingsFresh } from '@/features/things/useThingsFresh';
import type {
    BrokerInfo,
    Thing,
    ThingCatalogue,
} from '@/features/things/things';
import { owned } from '@/lib/projects';
import { index as projectThings } from '@/routes/projects/things';
import { destroy, index as ownThings, show, update } from '@/routes/things';

const props = defineProps<{
    things: Thing[];
    can: { manage: boolean };
    urls: { store: string };
    broker: BrokerInfo;
    catalogue: ThingCatalogue;
}>();

watchEffect(() =>
    setLayoutProps({
        breadcrumbs: [
            { title: 'Things', href: owned(ownThings, projectThings)() },
        ],
    }),
);

const page = usePage();
const where = computed(() => page.props.project?.name ?? 'your own space');

/** What a thing said last, as the list was given it (kept fresh below). */
const lastOf = (thing: Thing) => thing.last_message;

const making = ref(false);

function make(name: string) {
    const known = new Set(props.things.map((thing) => thing.ref_id));

    router.post(
        props.urls.store,
        { name },
        {
            preserveScroll: true,
            onSuccess: () => {
                making.value = false;

                // Its own page at once, to wire it and get its sketch
                const made = props.things.find(
                    (thing) => !known.has(thing.ref_id),
                );

                if (made) {
                    router.visit(show(made.ref_id).url);
                }
            },
        },
    );
}

const renaming = ref<Thing | null>(null);

function rename(name: string) {
    if (renaming.value) {
        router.patch(
            update(renaming.value.ref_id).url,
            { name },
            {
                preserveScroll: true,
                onSuccess: () => (renaming.value = null),
            },
        );
    }
}

const removing = ref<Thing | null>(null);

function remove() {
    if (removing.value) {
        router.delete(destroy(removing.value.ref_id).url, {
            preserveScroll: true,
            onFinish: () => (removing.value = null),
        });
    }
}

// Whether each is on, kept fresh while the page is looked at
useThingsFresh('things');
</script>

<template>
    <Head title="Things" />

    <div class="mx-auto w-full max-w-4xl space-y-5 p-4 md:p-6">
        <PageHeader
            :icon="RadioTower"
            title="Things"
            :description="`Real boards, in ${where}: an ESP32 on a robot, a sensor by the door. Each logs in to this machine's MQTT broker with its ref and secret, and is driven like its twin.`"
        >
            <Button
                v-if="can.manage"
                data-test="thing-new"
                @click="making = true"
            >
                <Plus /> New thing
            </Button>
        </PageHeader>

        <p
            v-if="!broker.on"
            class="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm"
            data-test="thing-no-broker"
        >
            There's no MQTT broker on this machine yet, so things can't log in.
            Things can still be made, and their sketches written.
        </p>

        <EmptyState
            v-if="!things.length"
            :icon="RadioTower"
            title="No things yet"
        >
            <p class="text-muted-foreground max-w-md text-sm">
                Make one for each board. Its starter sketch has its login filled
                in: put in your Wi-Fi and upload it.
            </p>
        </EmptyState>

        <ul v-else class="grid gap-3 sm:grid-cols-2">
            <li
                v-for="thing in things"
                :key="thing.ref_id"
                class="bg-card flex flex-col gap-3 rounded-xl border p-4"
                data-test="thing"
            >
                <div class="flex items-start gap-3">
                    <span
                        class="bg-primary/10 text-primary relative flex size-9 shrink-0 items-center justify-center rounded-lg"
                    >
                        <RadioTower class="size-4" />
                        <span
                            class="ring-card absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-2"
                            :class="
                                thing.online
                                    ? 'bg-emerald-500'
                                    : 'bg-muted-foreground/40'
                            "
                        />
                    </span>
                    <div class="min-w-0 flex-1">
                        <p class="truncate font-medium">{{ thing.name }}</p>
                        <p
                            class="text-muted-foreground truncate text-xs"
                            data-test="thing-seen"
                        >
                            {{ seenLabel(thing) }} · {{ thing.ref_id }}
                        </p>
                    </div>
                    <template v-if="can.manage">
                        <Tip :text="`Rename ${thing.name}`">
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                :aria-label="`Rename ${thing.name}`"
                                @click="renaming = thing"
                            >
                                <Pencil />
                            </Button>
                        </Tip>
                        <Tip :text="`Delete ${thing.name}`">
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                :aria-label="`Delete ${thing.name}`"
                                @click="removing = thing"
                            >
                                <Trash2 />
                            </Button>
                        </Tip>
                    </template>
                </div>
                <p
                    class="text-muted-foreground line-clamp-2 font-mono text-[11px] break-all"
                >
                    {{
                        lastOf(thing)
                            ? oneLine(lastOf(thing))
                            : 'Nothing said yet.'
                    }}
                </p>
                <Button variant="outline" size="sm" class="mt-auto" as-child>
                    <Link :href="show(thing.ref_id).url" data-test="thing-open">
                        Open
                    </Link>
                </Button>
            </li>
        </ul>

        <NameDialog
            v-model:open="making"
            title="New thing"
            submit-label="Make it"
            @submit="make"
        />

        <NameDialog
            :open="renaming !== null"
            title="Rename"
            submit-label="Rename"
            :initial="renaming?.name"
            @update:open="$event || (renaming = null)"
            @submit="rename"
        />

        <DeleteDialog
            :open="removing !== null"
            :name="removing?.name ?? ''"
            description="Its board can't log in any more, and workflows that hear or tell it fail until another is chosen."
            @update:open="$event || (removing = null)"
            @confirm="remove"
        />
    </div>
</template>
