<script setup lang="ts">
import { LoaderCircle, Usb } from '@lucide/vue';
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { askForPort, canUseSerial } from '@/lib/webSerial';
import { flashOverUsb } from './arduino/flash';
import type { FlashStage } from './arduino/flash';

// The sketch just run here, written to a real Uno on USB (Web Serial:
// Chrome or Edge on a computer). Shown only where the browser can.
const props = defineProps<{
    // The compiled program, Intel HEX
    hex: string;
}>();

const can = canUseSerial();
const stage = ref<FlashStage | null>(null);
const done = ref(0);
const total = ref(0);
const problem = ref('');
const busy = computed(() => stage.value !== null && stage.value !== 'done');

const SAID: Record<FlashStage, string> = {
    connecting: 'Reaching the board…',
    writing: 'Writing',
    checking: 'Checking',
    done: 'On the board: it runs now.',
};

const upload = async () => {
    problem.value = '';

    try {
        const port = await askForPort();

        // None chosen: nothing to say
        if (!port) {
            return;
        }

        stage.value = 'connecting';
        await flashOverUsb(port, props.hex, {
            onProgress(now, bytes, all) {
                stage.value = now;
                done.value = bytes;
                total.value = all;
            },
        });
    } catch (error) {
        stage.value = null;
        problem.value =
            (error as Error).message || 'It couldn’t be written to the board.';
    }
};

const share = computed(() =>
    total.value ? Math.round((100 * done.value) / total.value) : 0,
);
</script>

<template>
    <div v-if="can" class="space-y-1.5" data-test="upload-to-uno">
        <Button
            size="sm"
            variant="outline"
            :disabled="busy"
            data-test="upload-to-uno-start"
            @click="upload"
        >
            <LoaderCircle v-if="busy" class="size-4 animate-spin" />
            <Usb v-else class="size-4" />
            Upload to a real Uno
        </Button>
        <div
            v-if="stage"
            class="space-y-1 text-xs"
            role="status"
            data-test="upload-to-uno-progress"
        >
            <p
                :class="
                    stage === 'done'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-muted-foreground'
                "
            >
                {{ SAID[stage]
                }}{{
                    stage === 'writing' || stage === 'checking'
                        ? ` ${share}%`
                        : ''
                }}
            </p>
            <div
                v-if="busy"
                class="bg-muted h-1.5 overflow-hidden rounded-full"
                aria-hidden="true"
            >
                <div
                    class="bg-primary h-full transition-[width]"
                    :style="{
                        width: `${stage === 'checking' ? 50 + share / 2 : share / 2}%`,
                    }"
                />
            </div>
        </div>
        <p
            v-if="problem"
            class="text-xs text-red-600"
            data-test="upload-to-uno-problem"
        >
            {{ problem }}
        </p>
    </div>
</template>
