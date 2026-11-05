<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { Sparkles, X } from '@lucide/vue';
import { ref } from 'vue';
import { Button } from '@/components/ui/button';
import Tip from '@/components/common/Tip.vue';
import { WHATS_NEW, WHATS_NEW_SINCE } from '../whatsNew';

// What came lately, each a way into the guide's page on it. Hidden on this
// device until something newer comes (a new WHATS_NEW_SINCE).
const KEY = 'zyrenn.whatsNewHidden';

const read = () => {
    try {
        return localStorage.getItem(KEY);
    } catch {
        return null;
    }
};

const shown = ref(read() !== WHATS_NEW_SINCE);

const hide = () => {
    shown.value = false;

    try {
        localStorage.setItem(KEY, WHATS_NEW_SINCE);
    } catch {
        // Comes back next time; nothing lost
    }
};
</script>

<template>
    <section
        v-if="shown"
        class="bg-card flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5"
        data-test="whats-new"
    >
        <Sparkles class="text-primary mt-1 size-4 shrink-0" />
        <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <h2 class="mr-1 text-sm font-semibold">New lately</h2>
            <Link
                v-for="item in WHATS_NEW"
                :key="item.href"
                :href="item.href"
                class="bg-muted hover:bg-accent rounded-full px-2.5 py-1 text-xs"
                data-test="whats-new-item"
                >{{ item.title }}</Link
            >
        </div>
        <Tip text="Hide this">
            <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Hide what's new"
                data-test="whats-new-hide"
                @click="hide"
            >
                <X />
            </Button>
        </Tip>
    </section>
</template>
