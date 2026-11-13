<script setup lang="ts">
import { router } from '@inertiajs/vue3';
import { ref } from 'vue';
import InputError from '@/components/common/InputError.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { LimitKind, RunLimitsShown } from '@/features/workflow/types';
import { limits as saveLimits } from '@/routes/admin/code';

// The most any workflow's runs may set (RunLimits, #161), for the app's
// admins: a workflow above it gets it. Minutes left empty: as long as a run
// likes. Never past the ceilings.

const props = defineProps<{
    shown: RunLimitsShown & { ceiling: Record<LimitKind, number> };
}>();

const FIELDS: { kind: LimitKind; label: string; unit: string }[] = [
    { kind: 'steps', label: 'Steps a run may begin', unit: 'steps' },
    { kind: 'minutes', label: 'Minutes a run may go on', unit: 'minutes' },
    { kind: 'kb', label: 'KB a step may give out', unit: 'KB' },
    { kind: 'depth', label: 'How deep runs may set off runs', unit: 'deep' },
    { kind: 'tokens', label: 'AI tokens a run may use', unit: 'tokens' },
    { kind: 'at_once', label: 'Steps a run may run at once', unit: 'at once' },
];

// Those that may be no limit at all
const UNLIMITED: LimitKind[] = ['minutes', 'tokens', 'at_once'];

const typed = ref<Record<LimitKind, string>>(
    Object.fromEntries(
        FIELDS.map(({ kind }) => [kind, String(props.shown.most[kind] ?? '')]),
    ) as Record<LimitKind, string>,
);
const errors = ref<Record<string, string>>({});
const saving = ref(false);

const said = (value: number | null) =>
    value === null ? 'no limit' : value.toLocaleString();

function save() {
    router.patch(
        saveLimits().url,
        Object.fromEntries(
            FIELDS.map(({ kind }) => [
                kind,
                typed.value[kind].trim() === ''
                    ? null
                    : Number(typed.value[kind]),
            ]),
        ),
        {
            preserveScroll: true,
            onStart: () => (saving.value = true),
            onFinish: () => (saving.value = false),
            onError: (problems) => (errors.value = problems),
            onSuccess: () => (errors.value = {}),
        },
    );
}
</script>

<template>
    <section class="space-y-4 rounded-xl border p-4" data-run-limits-admin>
        <div>
            <h2 class="text-sm font-semibold">Limits on a run</h2>
            <p class="text-muted-foreground text-xs">
                The most any workflow may set. One set higher gets this; one
                that sets none gets what every run is given.
            </p>
        </div>

        <form class="grid gap-4 sm:grid-cols-2" @submit.prevent="save">
            <div v-for="field in FIELDS" :key="field.kind" class="grid gap-1.5">
                <Label :for="`most-${field.kind}`">{{ field.label }}</Label>
                <Input
                    :id="`most-${field.kind}`"
                    v-model="typed[field.kind]"
                    inputmode="numeric"
                    :placeholder="
                        UNLIMITED.includes(field.kind) ? 'No limit' : ''
                    "
                    :data-test="`run-limit-most-${field.kind}`"
                />
                <InputError :message="errors[field.kind]" />
                <p class="text-muted-foreground text-xs">
                    Given when none is set:
                    {{ said(shown.default[field.kind]) }}. At most
                    {{ shown.ceiling[field.kind].toLocaleString() }}
                    {{ field.unit }}.
                </p>
            </div>

            <Button
                type="submit"
                size="sm"
                class="w-fit sm:col-span-2"
                :disabled="saving"
                data-test="run-limits-save"
            >
                Save limits
            </Button>
        </form>
    </section>
</template>
