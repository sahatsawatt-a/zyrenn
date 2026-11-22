<script setup lang="ts">
// Making a house (#140): an empty plan to draw on, one of the sample houses
// to start from, or a plan brought in from another program's file -- IFC,
// the building industry's own, or Sweet Home 3D's -- opened on its plan, or
// on its 3D when made from Houses.
import { router } from '@inertiajs/vue3';
import { FileUp, LoaderCircle, SquareDashed } from '@lucide/vue';
import { ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { owned } from '@/lib/projects';
import { store } from '@/routes/floorplans';
import { store as projectStore } from '@/routes/projects/floorplans';
import { readPlanFile } from '../files';
import type { PlanItem, PlanSettings } from '../model';
import { SAMPLES, sampleItems } from '../samples';

const open = defineModel<boolean>('open', { required: true });

const props = defineProps<{
    /** Made from Houses: opened on its 3D. */
    house?: boolean;
}>();

const making = ref<string | null>(null);
const storeRoute = owned(store, projectStore);
const file = ref<HTMLInputElement | null>(null);

const make = (
    key: string,
    body: { title: string; plan?: Partial<PlanSettings>; items?: PlanItem[] },
) => {
    making.value = key;
    router.post(
        storeRoute.url(),
        { ...body, house: !!props.house },
        {
            onError: (errors) =>
                toast.error(
                    Object.values(errors)[0] ?? 'It could not be made.',
                ),
            onFinish: () => (making.value = null),
        },
    );
};

const fromSample = (id: string) => {
    const sample = SAMPLES.find((one) => one.id === id)!;
    const { settings, items } = sampleItems(sample);
    make(id, {
        title: sample.title.replace(/\s*\(.*\)$/, ''),
        plan: settings,
        items,
    });
};

const fromFile = async (event: Event) => {
    const chosen = (event.target as HTMLInputElement).files?.[0];
    (event.target as HTMLInputElement).value = '';

    if (!chosen) {
        return;
    }

    making.value = 'file';

    try {
        const read = await readPlanFile(chosen);
        make('file', {
            title: read.title,
            plan: read.settings,
            items: read.items,
        });
    } catch (error) {
        making.value = null;
        toast.error(
            error instanceof Error
                ? error.message
                : 'That file could not be read.',
        );
    }
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-lg" data-test="new-house">
            <DialogHeader>
                <DialogTitle>A new house</DialogTitle>
                <DialogDescription>
                    Draw one from nothing, start from a sample, or bring one in
                    from another program.
                </DialogDescription>
            </DialogHeader>

            <div class="grid gap-2">
                <Button
                    variant="outline"
                    class="h-auto justify-start py-2.5"
                    :disabled="!!making"
                    data-test="new-house-empty"
                    @click="make('empty', { title: '' })"
                >
                    <LoaderCircle
                        v-if="making === 'empty'"
                        class="animate-spin"
                    />
                    <SquareDashed v-else />
                    <span class="text-left">
                        <span class="block">An empty plan</span>
                        <span
                            class="text-muted-foreground block text-xs font-normal"
                            >Walls, doors and rooms drawn to scale, in
                            metres</span
                        >
                    </span>
                </Button>

                <p class="text-muted-foreground pt-1 text-xs font-medium">
                    Start from a sample
                </p>
                <button
                    v-for="sample in SAMPLES"
                    :key="sample.id"
                    type="button"
                    class="hover:bg-muted flex items-start gap-2 rounded-lg border px-3 py-2 text-left disabled:opacity-50"
                    :disabled="!!making"
                    :data-test="`new-house-${sample.id}`"
                    @click="fromSample(sample.id)"
                >
                    <LoaderCircle
                        v-if="making === sample.id"
                        class="mt-0.5 size-4 shrink-0 animate-spin"
                    />
                    <span>
                        <span class="block text-sm">{{ sample.title }}</span>
                        <span class="text-muted-foreground block text-xs">{{
                            sample.about
                        }}</span>
                    </span>
                </button>

                <p class="text-muted-foreground pt-1 text-xs font-medium">
                    From a file
                </p>
                <Button
                    variant="outline"
                    class="justify-start"
                    :disabled="!!making"
                    data-test="new-house-file"
                    @click="file?.click()"
                >
                    <LoaderCircle
                        v-if="making === 'file'"
                        class="animate-spin"
                    />
                    <FileUp v-else />
                    IFC or Sweet Home 3D…
                </Button>
                <input
                    ref="file"
                    type="file"
                    accept=".ifc,.sh3d,.xml"
                    class="hidden"
                    data-test="new-house-input"
                    @change="fromFile"
                />
            </div>
        </DialogContent>
    </Dialog>
</template>
