<script setup lang="ts">
import { Globe, TabletSmartphone } from '@lucide/vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Size } from '../../types';
import { SCREENS } from './screens';

// Where a check built by clicking starts: its name, and the page it opens on
// a screen of a size -- or, given devices, the app it starts in on one.

const name = defineModel<string>('name', { required: true });
const startIn = defineModel<'page' | 'device'>('startIn', { required: true });
const app = defineModel<string>('app', { required: true });
const address = defineModel<string>('address', { required: true });
const size = defineModel<Size>('size', { required: true });

defineProps<{ devices?: boolean }>();
const emit = defineEmits<{ begin: [] }>();
</script>

<template>
    <form
        class="mx-auto w-full max-w-lg space-y-4 py-6"
        data-test="build-start"
        @submit.prevent="emit('begin')"
    >
        <label class="block space-y-1.5 text-sm">
            <span class="font-medium">What it checks</span>
            <Input
                v-model="name"
                placeholder="Logging in, say"
                data-test="build-name"
            />
        </label>
        <div v-if="devices" class="space-y-1.5 text-sm">
            <span class="block font-medium">Where it is done</span>
            <SegmentTabs
                v-model="startIn"
                :options="[
                    {
                        value: 'page',
                        label: 'In a browser',
                        icon: Globe,
                        test: 'build-in-browser',
                    },
                    {
                        value: 'device',
                        label: 'On an Android device',
                        icon: TabletSmartphone,
                        test: 'build-on-device',
                    },
                ]"
                label="Where it is done"
            />
        </div>
        <label v-if="startIn === 'device'" class="block space-y-1.5 text-sm">
            <span class="font-medium">The app it starts in</span>
            <Input
                v-model="app"
                placeholder="Its package, e.g. com.example.app -- or empty to start where the device is"
                class="font-mono text-xs"
                data-test="build-app"
            />
        </label>
        <label v-else class="block space-y-1.5 text-sm">
            <span class="font-medium">The page it starts on</span>
            <div class="relative">
                <Globe
                    class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
                />
                <Input
                    v-model="address"
                    placeholder="https://"
                    class="pl-9"
                    data-test="build-address"
                />
            </div>
        </label>
        <div v-if="startIn === 'page'" class="space-y-1.5 text-sm">
            <span class="block font-medium">The screen it is done on</span>
            <SegmentTabs v-model="size" :options="SCREENS" label="Screen" />
        </div>
        <Button
            type="submit"
            class="w-full"
            :disabled="
                startIn === 'page' &&
                !/^(https?:\/\/[^/\s]+|data:text\/html)/i.test(address)
            "
            data-test="build-open"
        >
            {{ startIn === 'device' ? 'Start on the device' : 'Open it' }}
        </Button>
    </form>
</template>
