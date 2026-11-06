<script setup lang="ts">
import { computed } from 'vue';
import { Switch } from '@/components/ui/switch';
import { IN_HELP } from '@/lib/appFamilies';
import { APPS } from '@/lib/apps';
import type { AppGroup, AppKey } from '@/types/apps';

// A space's apps, grouped as its sidebar groups them, each switched on or
// off -- a project's in its settings, one's own in one's settings. Switching
// one off only takes it out of the sidebar: what is in it stays.
const props = defineProps<{
    groups: AppGroup[];
    on: AppKey[];
    canChange: boolean;
    // One's own space: the apps only a project has are left out
    personal?: boolean;
}>();

const emit = defineEmits<{ toggle: [key: AppKey, on: boolean] }>();

const shown = computed(() =>
    props.groups
        .map((group) => ({
            group,
            apps: group.apps.filter(
                (key) =>
                    APPS[key] &&
                    !IN_HELP.includes(key) &&
                    !(props.personal && APPS[key].projectOnly),
            ),
        }))
        .filter(({ apps }) => apps.length > 0),
);
</script>

<template>
    <div class="flex flex-col gap-5" data-test="apps-editor">
        <div v-for="{ group, apps } in shown" :key="group.title ?? apps.join()">
            <p
                v-if="group.title"
                class="text-muted-foreground mb-1.5 text-xs font-medium tracking-wide uppercase"
            >
                {{ group.title }}
            </p>
            <ul class="divide-y rounded-lg border">
                <li
                    v-for="key in apps"
                    :key="key"
                    class="flex items-center gap-3 px-3 py-2.5"
                    :data-app="key"
                >
                    <span
                        class="bg-muted flex size-8 shrink-0 items-center justify-center rounded-md"
                    >
                        <component :is="APPS[key].icon" class="size-4" />
                    </span>
                    <label
                        :for="`app-${key}`"
                        class="min-w-0 flex-1 cursor-pointer"
                    >
                        <span class="block text-sm font-medium">{{
                            APPS[key].title
                        }}</span>
                        <span
                            class="text-muted-foreground block truncate text-xs"
                            :title="APPS[key].about"
                            >{{ APPS[key].about }}</span
                        >
                    </label>
                    <Switch
                        :id="`app-${key}`"
                        :model-value="on.includes(key)"
                        :disabled="!canChange"
                        :aria-label="APPS[key].title"
                        :data-test="`app-switch-${key}`"
                        @update:model-value="emit('toggle', key, $event)"
                    />
                </li>
            </ul>
        </div>
    </div>
</template>
