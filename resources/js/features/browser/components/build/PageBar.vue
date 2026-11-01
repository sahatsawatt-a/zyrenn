<script setup lang="ts">
import { Globe, Loader2, Lock, TabletSmartphone } from '@lucide/vue';
import { computed } from 'vue';
import SegmentTabs from '@/components/common/SegmentTabs.vue';
import type { Look, Size } from '../../types';
import { SCREEN_ICONS } from './screens';

// The bar over the page a check is built on, as a browser's: where the page
// is now and the screen it is on -- or, on a device, which device it is.

const props = defineProps<{
    onDevice: string | null;
    page: Look | null;
    // Where the page is now, or where it starts
    url: string;
    doing: string | null;
    size: Size;
}>();
const emit = defineEmits<{ resize: [size: Size] }>();

// Where the page is now, as an address bar shows it
const shownAddress = computed(() => {
    const url = props.url;

    if (url.toLowerCase().startsWith('data:')) {
        return { secure: false, host: 'A page of its own', path: '' };
    }

    try {
        const parsed = new URL(url);

        return {
            secure: parsed.protocol === 'https:',
            host: parsed.host,
            path: `${parsed.pathname}${parsed.search}`.replace(/^\/$/, ''),
        };
    } catch {
        return { secure: false, host: url, path: '' };
    }
});
</script>

<template>
    <div class="bg-muted/50 flex items-center gap-2 border-b px-2 py-1.5">
        <div
            v-if="onDevice"
            class="bg-background flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md border px-2 text-xs"
            data-test="build-where"
        >
            <TabletSmartphone class="text-muted-foreground size-3 shrink-0" />
            <span class="truncate"
                ><span class="font-medium">{{
                    page?.device?.model ?? 'Android device'
                }}</span
                ><span v-if="page?.title" class="text-muted-foreground">
                    · {{ page.title }}</span
                ></span
            >
            <Loader2
                v-if="doing"
                class="text-muted-foreground ml-auto size-3 shrink-0 animate-spin"
            />
        </div>
        <div
            v-else
            class="bg-background flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md border px-2 text-xs"
            data-test="build-where"
        >
            <Lock
                v-if="shownAddress.secure"
                class="size-3 shrink-0 text-emerald-600"
            />
            <Globe v-else class="text-muted-foreground size-3 shrink-0" />
            <span class="truncate"
                ><span class="font-medium">{{ shownAddress.host }}</span
                ><span class="text-muted-foreground">{{
                    shownAddress.path
                }}</span></span
            >
            <Loader2
                v-if="doing"
                class="text-muted-foreground ml-auto size-3 shrink-0 animate-spin"
            />
        </div>
        <SegmentTabs
            v-if="!onDevice"
            :model-value="size"
            :options="SCREEN_ICONS"
            label="Screen"
            @update:model-value="emit('resize', $event as Size)"
        />
    </div>
</template>
