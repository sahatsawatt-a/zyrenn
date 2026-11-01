<script setup lang="ts">
import { Link, usePage } from '@inertiajs/vue3';
import { Check } from '@lucide/vue';
import { computed } from 'vue';
import Tip from '@/components/common/Tip.vue';
import { Label } from '@/components/ui/label';
import type { Options, Setting, StepNode } from '@/features/workflow/types';
import { page as codeAdmin } from '@/routes/admin/code';

// Libraries for Run code: those the admins added for its language, each a
// switch, and any it names that are gone, so they can be taken off.

const props = defineProps<{
    setting: Setting;
    step: StepNode;
    options: Options;
    editable: boolean;
}>();

const emit = defineEmits<{ set: [next: unknown] }>();

const page = usePage();

const chosen = computed(() =>
    Array.isArray(props.step.config.libraries)
        ? (props.step.config.libraries as string[])
        : [],
);

const libraries = computed(() => {
    const offered =
        props.options.libraries?.[
            String(props.step.config.language ?? 'javascript')
        ] ?? [];

    return [
        ...offered.map((one) => ({
            ...one,
            on: chosen.value.includes(one.name),
            gone: false,
        })),
        ...chosen.value
            .filter((name) => !offered.some((one) => one.name === name))
            .map((name) => ({ name, version: null, on: true, gone: true })),
    ];
});

function toggleLibrary(name: string) {
    const value = props.step.config[props.setting.name];
    const now = Array.isArray(value) ? (value as string[]) : [];

    emit(
        'set',
        now.includes(name) ? now.filter((one) => one !== name) : [...now, name],
    );
}
</script>

<template>
    <div class="grid grid-cols-1 gap-2" data-setting-libraries>
        <Label>{{ setting.label }}</Label>
        <div v-if="libraries.length" class="flex flex-wrap gap-1.5">
            <Tip
                v-for="library in libraries"
                :key="library.name"
                :text="
                    library.gone
                        ? 'Not there any more: take it off'
                        : library.version
                          ? `${library.name} ${library.version}`
                          : library.name
                "
            >
                <button
                    type="button"
                    class="inline-flex h-7 items-center gap-1 rounded-full border px-2.5 font-mono text-xs transition-colors"
                    :class="
                        library.gone
                            ? 'border-destructive/50 text-destructive line-through'
                            : library.on
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'text-muted-foreground hover:text-foreground'
                    "
                    :aria-pressed="library.on"
                    :disabled="!editable"
                    :data-library="library.name"
                    @click="toggleLibrary(library.name)"
                >
                    <Check v-if="library.on && !library.gone" class="size-3" />
                    {{ library.name }}
                </button>
            </Tip>
        </div>
        <p v-else class="text-muted-foreground text-xs">
            None added for this language yet.
            <Link
                v-if="page.props.auth.user?.is_admin"
                :href="codeAdmin()"
                class="text-primary underline-offset-2 hover:underline"
                >Add some</Link
            >
            <template v-else>The app’s admins add them.</template>
        </p>
    </div>
</template>
