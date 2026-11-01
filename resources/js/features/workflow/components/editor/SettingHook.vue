<script setup lang="ts">
import { Check, Copy } from '@lucide/vue';
import { computed, ref } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import type { Setting } from '@/features/workflow/types';

// A webhook's address, to give the service that calls it: copied with a
// click, and a warning while nothing outside can reach the app.

const props = defineProps<{
    setting: Setting;
    // Its token
    value: unknown;
    // Where the app's webhooks are reached from outside, if they are
    hooks: string | null;
}>();

const hookUrl = computed(
    () => `${props.hooks ?? '/hooks/w/'}${String(props.value ?? '')}`,
);
const copied = ref(false);

async function copyHook() {
    await navigator.clipboard.writeText(hookUrl.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
}
</script>

<template>
    <div class="grid grid-cols-1 gap-2">
        <Label>{{ setting.label }}</Label>
        <div class="flex items-center gap-1.5">
            <code
                class="bg-muted/50 min-w-0 flex-1 truncate rounded-md border px-2 py-1.5 text-[11px]"
                data-hook-url
                >{{ hookUrl }}</code
            >
            <Tip text="Copy the address">
                <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label="Copy the address"
                    @click="copyHook"
                >
                    <Check v-if="copied" />
                    <Copy v-else />
                </Button>
            </Tip>
        </div>
        <p v-if="!hooks" class="text-xs text-amber-700 dark:text-amber-400">
            Nothing outside can reach this app yet: set WORKFLOWS_PUBLIC_URL to
            its public address.
        </p>
    </div>
</template>
