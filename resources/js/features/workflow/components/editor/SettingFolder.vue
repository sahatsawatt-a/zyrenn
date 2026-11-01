<script setup lang="ts">
import { computed } from 'vue';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import type { Setting } from '@/features/workflow/types';

// A Drive folder: one there already, by its path, or a path of one's own --
// which can be worked out, and is made the first time it is needed.

const props = defineProps<{
    setting: Setting;
    value: unknown;
    // Its owner's Drive folders, each by its path
    folders?: string[];
    editable: boolean;
}>();

const emit = defineEmits<{ set: [next: unknown] }>();

// Whether a path of one's own was chosen, before one is written
const typed = defineModel<boolean | undefined>('own');

const OWN_FOLDER = '__own__';

const folderOptions = computed(() => [
    ...(props.folders ?? []).map((path) => ({
        value: path,
        label: path,
    })),
    { value: OWN_FOLDER, label: 'Another, by its path…' },
]);

const folderMode = computed(() => {
    const now = String(props.value ?? '');

    return typed.value || (now !== '' && !(props.folders ?? []).includes(now))
        ? OWN_FOLDER
        : now || null;
});

function pickFolder(picked: string | null) {
    typed.value = picked === OWN_FOLDER;

    if (picked !== OWN_FOLDER) {
        emit('set', picked);
    }
}
</script>

<template>
    <div class="grid grid-cols-1 gap-2">
        <Label :for="`setting-${setting.name}`">{{ setting.label }}</Label>
        <PickOne
            :id="`setting-${setting.name}`"
            :model-value="folderMode"
            :options="folderOptions"
            :none="
                setting.anywhere
                    ? 'Anywhere in the Drive'
                    : 'The top of the Drive'
            "
            :disabled="!editable"
            @update:model-value="pickFolder"
        />
        <Input
            v-if="folderMode === OWN_FOLDER"
            :model-value="String(value ?? '')"
            class="font-mono text-xs"
            placeholder="Receipts/{{ trigger.sender.name }}"
            :disabled="!editable"
            aria-label="Folder, by its path"
            data-takes-data="template"
            @update:model-value="emit('set', String($event))"
        />
        <p
            v-if="folderMode === OWN_FOLDER && !setting.anywhere"
            class="text-muted-foreground text-xs"
        >
            Folders not there yet are made.
        </p>
    </div>
</template>
