<script setup lang="ts">
import { computed } from 'vue';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import { LINKED } from '@/features/workflow/settings';
import type { Options, Setting } from '@/features/workflow/types';
import { currentProject } from '@/lib/projects';

// A room: one of the owner's chats, or worked out while it runs. For a
// trigger, every chat linked to a service too; for a step, a room worked
// out from earlier steps instead.

const props = defineProps<{
    setting: Setting;
    value: unknown;
    options: Options;
    editable: boolean;
}>();

const emit = defineEmits<{ set: [next: unknown] }>();

// Whether it was chosen to be worked out, before a formula says so
const byFormula = defineModel<boolean | undefined>('own');

const FORMULA = '__formula__';
// Any of a project's chats with customers (References::CUSTOMERS)
const CUSTOMERS = '*customers';
// The services a room can be linked to a chat on (ChatRoom::LINKS)
const LINKS = {
    telegram: 'Telegram',
    line: 'LINE',
    whatsapp: 'WhatsApp',
    instagram: 'Instagram',
    channel: 'a custom channel',
};

const roomOptions = computed(() => [
    ...(props.setting.linked
        ? [
              // A project's: every one of its chats with customers, whichever service
              ...(currentProject()
                  ? [{ value: CUSTOMERS, label: 'Any chat with a customer' }]
                  : []),
              ...Object.entries(LINKS).map(([service, name]) => ({
                  value: `${LINKED}:${service}`,
                  label: `Any chat linked to ${name}`,
              })),
          ]
        : []),
    ...props.options.rooms.map((r) => ({ value: r.ref_id, label: r.title })),
    ...(props.setting.linked
        ? []
        : [{ value: FORMULA, label: 'Worked out from earlier steps…' }]),
]);

const roomMode = computed(() => {
    const now = String(props.value ?? '');

    return byFormula.value || now.includes('{{') ? FORMULA : now;
});

function pickRoom(picked: string | null) {
    byFormula.value = picked === FORMULA;
    emit('set', picked === FORMULA ? '{{ node("").room }}' : picked);
}
</script>

<template>
    <div class="grid grid-cols-1 gap-2">
        <Label :for="`setting-${setting.name}`">{{ setting.label }}</Label>
        <PickOne
            :id="`setting-${setting.name}`"
            :model-value="roomMode || null"
            :options="roomOptions"
            placeholder="Choose a chat…"
            :disabled="!editable"
            @update:model-value="pickRoom"
        />
        <Input
            v-if="roomMode === FORMULA"
            :model-value="String(value ?? '')"
            class="font-mono text-xs"
            placeholder='{{ node("find").room }}'
            :disabled="!editable"
            aria-label="Room, worked out"
            data-takes-data="template"
            @update:model-value="emit('set', String($event))"
        />
    </div>
</template>
