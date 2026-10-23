<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { FileCode, LoaderCircle } from '@lucide/vue';
import { computed, ref, shallowRef, watch } from 'vue';
import CodeEditor from '@/components/common/CodeEditor.vue';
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
import { owned } from '@/lib/projects';
import { xsrfToken } from '@/lib/utils';
import { openscad, store } from '@/routes/designs';
import { store as projectStore } from '@/routes/projects/designs';
import type { Built } from '../engine/build';
import { buildDesign } from '../engine/build';
import { evaluateDesign } from '../lang/evaluate';
import { UNITS, parseDesign } from '../lang/parse';
import DesignPreview from './DesignPreview.vue';

// OpenSCAD pasted in -- from a file found online, or written by an AI --
// read into a design (App\Support\Design\OpenScad) and shown before it is
// made one: what it comes to, what it can't make by its OpenSCAD line, and
// what it reads only near enough. The design made is an ordinary one, its
// variables sizes with sliders.

const props = defineProps<{ folder: string | null }>();
const open = defineModel<boolean>('open', { required: true });

type Read = {
    source: string;
    problems: { line: number; message: string }[];
    notes: string[];
};

const scad = ref('');
const title = ref('');
const read = ref<Read | null>(null);
const reading = ref(false);
const making = ref(false);
const failed = ref('');
const built = shallowRef<Built | null>(null);

watch(open, (now) => {
    if (now) {
        read.value = null;
        built.value = null;
        failed.value = '';
    }
});

// What is pasted is read again once it rests, so the preview follows it
let timer: ReturnType<typeof setTimeout> | undefined;
watch(scad, () => {
    clearTimeout(timer);
    timer = setTimeout(readIt, 600);
});

const readIt = async () => {
    if (scad.value.trim() === '') {
        read.value = null;
        built.value = null;

        return;
    }

    reading.value = true;
    failed.value = '';

    try {
        const answer = await fetch(openscad.url(), {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: JSON.stringify({ openscad: scad.value }),
        });

        if (!answer.ok) {
            throw new Error('Couldn’t read it just now.');
        }

        read.value = (await answer.json()) as Read;

        if (read.value.problems.length === 0) {
            const design = parseDesign(read.value.source);
            built.value = await buildDesign(
                evaluateDesign(design).parts,
                UNITS[design.settings.units],
            );
        } else {
            built.value = null;
        }
    } catch (error) {
        failed.value = (error as Error).message;
    } finally {
        reading.value = false;
    }
};

const ready = computed(
    () => read.value !== null && read.value.problems.length === 0,
);
const marks = computed(() => read.value?.problems.map((p) => p.line) ?? []);

const make = () => {
    if (!read.value) {
        return;
    }

    making.value = true;
    router.post(
        owned(store, projectStore).url(),
        {
            title: title.value.trim() || 'From OpenSCAD',
            source: read.value.source,
            folder: props.folder,
        },
        { onFinish: () => (making.value = false) },
    );
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-3xl" data-test="openscad-dialog">
            <DialogHeader>
                <DialogTitle>From OpenSCAD</DialogTitle>
                <DialogDescription>
                    Paste OpenSCAD, from a file or an AI. It becomes a design of
                    its own: its variables are sizes you can slide, its shapes
                    parts you can move.
                </DialogDescription>
            </DialogHeader>

            <div class="grid min-w-0 gap-3 md:grid-cols-2">
                <div class="flex min-w-0 flex-col gap-2">
                    <Input
                        v-model="title"
                        placeholder="Title"
                        aria-label="Title"
                        data-test="openscad-title"
                    />
                    <CodeEditor
                        v-model="scad"
                        language="openscad"
                        label="OpenSCAD"
                        :height="300"
                        :marks="marks"
                        data-test="openscad-text"
                    />
                </div>

                <div class="flex min-w-0 flex-col gap-2">
                    <div
                        class="bg-muted/40 relative h-56 overflow-hidden rounded-md border md:h-[300px]"
                    >
                        <!-- Always there, as a design's view is: it draws each build it is handed -->
                        <DesignPreview :built="built">
                            <div
                                v-if="!built"
                                class="text-muted-foreground absolute inset-0 flex items-center justify-center gap-2 p-4 text-center text-sm"
                            >
                                <LoaderCircle
                                    v-if="reading"
                                    class="size-4 animate-spin"
                                />
                                <template v-else-if="!read">
                                    <FileCode class="size-4" /> The design shows
                                    here
                                </template>
                            </div>
                        </DesignPreview>
                    </div>

                    <ul
                        v-if="read?.problems.length"
                        class="text-destructive space-y-1 text-sm"
                        data-test="openscad-problems"
                    >
                        <li
                            v-for="p in read.problems"
                            :key="p.line + p.message"
                        >
                            Line {{ p.line }}: {{ p.message }}
                        </li>
                    </ul>
                    <ul
                        v-if="read?.notes.length"
                        class="text-muted-foreground space-y-1 text-xs"
                        data-test="openscad-notes"
                    >
                        <li v-for="note in read.notes" :key="note">
                            {{ note }}
                        </li>
                    </ul>
                    <p v-if="failed" class="text-destructive text-sm">
                        {{ failed }}
                    </p>
                </div>
            </div>

            <DialogFooter>
                <Button variant="outline" @click="open = false">Cancel</Button>
                <Button
                    :disabled="!ready || making"
                    data-test="openscad-make"
                    @click="make"
                >
                    <LoaderCircle v-if="making" class="animate-spin" />
                    Make the design
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
