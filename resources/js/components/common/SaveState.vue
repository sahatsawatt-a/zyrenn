<script setup lang="ts">
import { Check, CloudOff, LoaderCircle } from '@lucide/vue';
import Tip from '@/components/common/Tip.vue';
import type { Ref } from 'vue';
import type { SaveStatus } from '@/composables/useRevisionedSave';

// Whether what is open -- a design, a song -- is saved, by its title: a
// tick, a spinner while it saves, or a cloud struck through -- clicked, it
// tries again.
withDefaults(
    defineProps<{
        plan: {
            status: Ref<SaveStatus>;
            saveError: Ref<string>;
            retry: () => void;
        };
        // Its name for a test: data-test
        test?: string;
    }>(),
    { test: 'design-save-state' },
);
</script>

<template>
    <Tip
        :text="
            plan.status.value === 'error'
                ? `Not saved: ${plan.saveError.value}`
                : plan.status.value === 'saved'
                  ? 'Saved'
                  : 'Saving…'
        "
    >
        <button
            type="button"
            class="text-muted-foreground flex size-7 items-center justify-center"
            :aria-label="plan.status.value"
            :data-test="test"
            :data-state="plan.status.value"
            @click="plan.status.value === 'error' && plan.retry()"
        >
            <CloudOff
                v-if="plan.status.value === 'error'"
                class="text-destructive size-4"
            />
            <Check v-else-if="plan.status.value === 'saved'" class="size-4" />
            <LoaderCircle v-else class="size-4 animate-spin" />
        </button>
    </Tip>
</template>
