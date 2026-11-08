<script setup lang="ts">
import { Link } from '@inertiajs/vue3';
import { computed } from 'vue';
import { Label } from '@/components/ui/label';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import { LINKED } from '@/features/workflow/settings';
import type { Options, Setting, StepNode } from '@/features/workflow/types';
import { owned } from '@/lib/projects';
import { index as ownConnections } from '@/routes/connections';
import { index as projectConnections } from '@/routes/projects/connections';

// A setting chosen from a list, in a dropdown: one of its own choices, a
// connection, a table or one of its columns, a workflow, a knowledge base,
// an agent or a project.

const props = defineProps<{
    setting: Setting;
    step: StepNode;
    options: Options;
    // The step's table's columns
    columns: { value: string; label: string }[];
    editable: boolean;
}>();

const emit = defineEmits<{ set: [next: unknown] }>();

const connectionsPage = owned(ownConnections, projectConnections);

const connections = computed(() => [
    ...(props.setting.linked
        ? [
              {
                  value: LINKED,
                  label: `The chat's own ${props.setting.label.toLowerCase()}`,
                  hint: 'what it is linked through',
              },
          ]
        : []),
    ...props.options.connections
        .filter((c) =>
            (props.setting.services ?? []).some((service) =>
                service === 'ai' ? c.ai : c.service === service,
            ),
        )
        .map((c) => ({ value: c.ref_id, label: c.name, hint: c.label })),
]);

const choices = () =>
    Object.entries(props.setting.options ?? {})
        // Python only where the admins allow it, or where a step has it already
        .filter(
            ([value]) =>
                !(
                    props.step.type === 'data.code' &&
                    props.setting.name === 'language' &&
                    value === 'python' &&
                    !props.options.python &&
                    props.step.config.language !== 'python'
                ),
        )
        .map(([value, label]) => ({
            value,
            label,
        }));

const offered = computed(() => {
    const { options } = props;

    switch (props.setting.type) {
        case 'choice':
            return choices();
        case 'connection':
            return connections.value;
        case 'table':
            return options.tables.map((t) => ({
                value: t.ref_id,
                label: t.title,
            }));
        case 'project':
            return (options.projects ?? []).map((p) => ({
                value: p.ref_id,
                label: p.name,
            }));
        case 'workflow':
            return (options.workflows ?? []).map((w) => ({
                value: w.ref_id,
                label: w.title,
            }));
        case 'agent':
            return (options.agents ?? []).map((a) => ({
                value: a.ref_id,
                label: a.title,
                hint: `v${a.version}${a.model ? ` · ${a.model}` : ''}`,
            }));
        case 'knowledge':
            return (options.knowledge ?? []).map((k) => ({
                value: k.ref_id,
                label: k.title,
            }));
        case 'thing':
            return (options.things ?? []).map((t) => ({
                value: t.ref_id,
                label: t.title,
            }));
        default:
            return props.columns;
    }
});

const none = computed(() =>
    props.setting.required
        ? undefined
        : props.setting.type === 'column'
          ? 'Any row'
          : props.setting.type === 'project'
            ? 'This workflow’s own project'
            : 'None',
);
</script>

<template>
    <div class="grid grid-cols-1 gap-2">
        <Label :for="`setting-${setting.name}`">{{ setting.label }}</Label>
        <PickOne
            :id="`setting-${setting.name}`"
            :model-value="step.config[setting.name] as string | null"
            :options="offered"
            :none="none"
            :disabled="!editable"
            @update:model-value="emit('set', $event)"
        />
        <p
            v-if="setting.type === 'connection' && !connections.length"
            class="text-muted-foreground text-xs"
        >
            None of the right kind yet.
            <Link
                :href="connectionsPage()"
                class="text-primary underline-offset-2 hover:underline"
                >Add one</Link
            >
        </p>
    </div>
</template>
