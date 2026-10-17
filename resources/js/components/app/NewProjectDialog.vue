<script setup lang="ts">
import { Check, LoaderCircle } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import IconByName from '@/components/icons/IconByName.vue';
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
import { ask } from '@/features/browser/http';
import { APPS } from '@/lib/apps';
import { index as projectTypes } from '@/routes/project-types';
import type { ProjectType } from '@/types/apps';

// A new project: its name, and what kind of project it is -- a type brings
// the apps that kind of work needs, grouped its own way, and the rest can be
// switched on later in its settings.
const open = defineModel<boolean>('open', { required: true });

defineProps<{ busy?: boolean }>();

const emit = defineEmits<{ submit: [name: string, type: string] }>();

const name = ref('');
const types = ref<ProjectType[]>([]);
const chosen = ref('general');
const loading = ref(false);

watch(open, async (now) => {
    if (!now) {
        return;
    }

    name.value = '';

    if (types.value.length) {
        return;
    }

    loading.value = true;

    try {
        types.value = (
            await ask<{ types: ProjectType[] }>(projectTypes())
        ).types;

        // General, if there is one: nothing a new project could need is off
        if (!types.value.some((type) => type.key === chosen.value)) {
            chosen.value = types.value[0]?.key ?? 'general';
        }
    } catch {
        // Made without a type, it is General
        types.value = [];
    } finally {
        loading.value = false;
    }
});

// What each type starts with, in its own order
const appsOf = (type: ProjectType) =>
    type.groups
        .flatMap((group) => group.apps)
        .filter((key) => type.on.includes(key) && APPS[key]);

const ready = computed(() => !!name.value.trim());

const submit = () => {
    if (ready.value) {
        emit('submit', name.value.trim(), chosen.value);
    }
};
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent
            class="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 p-0 sm:max-w-2xl"
            data-test="new-project-dialog"
        >
            <form class="flex min-h-0 flex-1 flex-col" @submit.prevent="submit">
                <DialogHeader class="px-6 pt-6 pb-4 text-left">
                    <DialogTitle>New project</DialogTitle>
                    <DialogDescription>
                        Its type brings the apps that kind of work needs; any
                        other can be switched on later.
                    </DialogDescription>
                </DialogHeader>

                <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-2">
                    <Input
                        v-model="name"
                        placeholder="Name"
                        maxlength="255"
                        aria-label="Name"
                        autofocus
                    />

                    <div class="grid gap-2">
                        <Label id="project-type-label">Type</Label>
                        <p
                            v-if="loading"
                            class="text-muted-foreground flex items-center gap-2 text-sm"
                        >
                            <LoaderCircle class="size-4 animate-spin" />
                            Getting the types…
                        </p>
                        <div
                            v-else
                            class="grid gap-2 sm:grid-cols-2"
                            role="radiogroup"
                            aria-labelledby="project-type-label"
                        >
                            <button
                                v-for="type in types"
                                :key="type.key"
                                type="button"
                                role="radio"
                                :aria-checked="chosen === type.key"
                                class="hover:border-foreground/30 relative flex flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors"
                                :class="{
                                    'border-primary ring-primary/30 ring-2':
                                        chosen === type.key,
                                }"
                                :data-type="type.key"
                                data-test="project-type"
                                @click="chosen = type.key"
                            >
                                <span
                                    class="flex items-center gap-2 font-medium"
                                >
                                    <span
                                        class="bg-primary/10 text-primary flex size-7 items-center justify-center rounded-md"
                                    >
                                        <IconByName
                                            :name="type.icon"
                                            class="size-4"
                                        />
                                    </span>
                                    {{ type.name }}
                                    <Check
                                        v-if="chosen === type.key"
                                        class="text-primary ml-auto size-4"
                                    />
                                </span>
                                <span
                                    class="text-muted-foreground line-clamp-2 text-xs"
                                    >{{ type.description }}</span
                                >
                                <!-- The apps it starts with, by their pictures -->
                                <span
                                    class="text-muted-foreground flex flex-wrap gap-1"
                                    :aria-label="`Apps: ${appsOf(type)
                                        .map((key) => APPS[key].title)
                                        .join(', ')}`"
                                >
                                    <component
                                        :is="APPS[key].icon"
                                        v-for="key in appsOf(type)"
                                        :key="key"
                                        class="size-3.5"
                                    />
                                </span>
                            </button>
                        </div>
                    </div>
                </div>

                <DialogFooter class="border-t px-6 py-4">
                    <Button
                        type="button"
                        variant="secondary"
                        @click="open = false"
                        >Cancel</Button
                    >
                    <Button type="submit" :disabled="busy || !ready"
                        >Create</Button
                    >
                </DialogFooter>
            </form>
        </DialogContent>
    </Dialog>
</template>
