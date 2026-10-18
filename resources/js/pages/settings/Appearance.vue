<script setup lang="ts">
import { Head, router } from '@inertiajs/vue3';
import AppearanceTabs from '@/features/account/components/AppearanceTabs.vue';
import Heading from '@/components/common/Heading.vue';
import { Switch } from '@/components/ui/switch';
import { useSpellcheck } from '@/composables/useSpellcheck';
import { edit, update } from '@/routes/appearance';

defineOptions({
    layout: {
        breadcrumbs: [
            {
                title: 'Appearance settings',
                href: edit(),
            },
        ],
    },
});

// Kept with the person, so every device follows it
const spellcheck = useSpellcheck();

const setSpellcheck = (on: boolean) =>
    router.patch(
        update.url(),
        { spellcheck: on },
        { preserveScroll: true, preserveState: true },
    );
</script>

<template>
    <Head title="Appearance settings" />

    <h1 class="sr-only">Appearance settings</h1>

    <div class="space-y-6">
        <Heading
            variant="small"
            title="Appearance settings"
            description="Update the appearance settings for your account"
        />
        <AppearanceTabs />

        <label
            class="flex max-w-xl items-start justify-between gap-4"
            data-test="spellcheck-setting"
        >
            <span class="grid gap-1">
                <span class="text-sm font-medium">Check spelling</span>
                <span class="text-muted-foreground text-sm">
                    Underline misspelt words as you write. Code, diagrams and
                    link addresses are never checked.
                </span>
            </span>
            <Switch
                :model-value="spellcheck"
                data-test="spellcheck-switch"
                @update:model-value="setSpellcheck(!!$event)"
            />
        </label>
    </div>
</template>
