<script setup lang="ts">
import { usePage } from '@inertiajs/vue3';
import { CircleAlert, Copy, Lock, Trash2 } from '@lucide/vue';
import { computed, ref } from 'vue';
import NumberField from '@/components/common/NumberField.vue';
import ConditionField from '@/components/formula/ConditionField.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import DriveFileDialog from '@/features/chat/components/DriveFileDialog.vue';
import ModelPicker from '@/features/chat/components/ModelPicker.vue';
import NamedValues from '@/features/workflow/components/editor/NamedValues.vue';
import { useConnectionModels } from '@/features/workflow/composables/useConnectionModels';
import {
    USUAL_WIDTH,
    useSettingsWidth,
} from '@/features/workflow/composables/useSettingsWidth';
import type { Sample } from '@/features/workflow/composables/useTestData';
import { holds } from '@/features/workflow/settings';
import type {
    Field,
    NodeType,
    Options,
    Setting,
    StepNode,
} from '@/features/workflow/types';
import SettingCron from './SettingCron.vue';
import SettingFolder from './SettingFolder.vue';
import SettingHook from './SettingHook.vue';
import SettingLibraries from './SettingLibraries.vue';
import SettingPick from './SettingPick.vue';
import SettingRoom from './SettingRoom.vue';
import WorkflowFormulaBox from '@/features/workflow/components/editor/WorkflowFormulaBox.vue';
import { workflowOptions } from '@/features/workflow/formulaBox';
import SettingText from './SettingText.vue';
import StepMore from './StepMore.vue';
import StepSettingsHead from './StepSettingsHead.vue';

// One step's settings, beside the canvas: its name and whatever its kind is
// set up with. What is seldom changed -- the key formulas know it by, what a
// failure does -- is under "More".

const props = defineProps<{
    step: StepNode;
    type?: NodeType;
    problems: string[];
    editable: boolean;
    // Keys of the other steps, which this one's can't be
    takenKeys: Set<string>;
    // What its settings may choose from
    options: Options;
    // The test data beside it, and whether a part of it is being dragged
    dataShown: boolean;
    dragging: boolean;
    // One of two tabs over the canvas, on a narrow screen
    compact?: boolean;
    // What the test data gives each name, for a preview of its HTML
    samples?: Sample[];
}>();

const emit = defineEmits<{
    update: [patch: Partial<StepNode>];
    duplicate: [];
    remove: [];
    close: [];
    showData: [];
}>();

const { width, bounded, startResize } = useSettingsWidth();
const { models, loadingModels, usualModel } = useConnectionModels(props);
const page = usePage();

// --- its settings ---
const value = (setting: Setting) => props.step.config[setting.name];

const set = (setting: Setting, next: unknown) => {
    const config = { ...props.step.config, [setting.name]: next };

    // Run code in another language: code still as it started starts again in
    // that one, and libraries of the other are no use to it
    if (setting.name === 'language' && props.step.type === 'data.code') {
        const starts =
            props.type?.config.find((one) => one.name === 'code')?.starts ?? {};
        const was = String(props.step.config.language ?? 'javascript');

        if (
            starts[String(next)] &&
            String(props.step.config.code ?? '').trim() ===
                String(starts[was] ?? '').trim()
        ) {
            config.code = starts[String(next)];
        }

        config.libraries = [];
    }

    emit('update', { config });
};

// Chosen from a list, in a dropdown
const PICKED = [
    'choice',
    'connection',
    'table',
    'column',
    'workflow',
    'knowledge',
    'agent',
    'project',
    'thing',
];

// A room, a folder or a time chosen to be one's own, before it says so --
// by setting name
const own = ref<Record<string, boolean | undefined>>({});

// The setting a file is being chosen for in the Drive, while one is
const choosing = ref<Setting | null>(null);

function chosen(file: { ref_id: string }) {
    if (choosing.value) {
        set(choosing.value, file.ref_id);
    }
}

const fields = (setting: Setting): Field[] =>
    Array.isArray(value(setting)) ? (value(setting) as Field[]) : [];

// The step's table, for its columns
const table = computed(() =>
    props.options.tables.find((t) => t.ref_id === props.step.config.table),
);

const columns = computed(() =>
    (table.value?.columns ?? []).map((c) => ({
        value: c.name,
        label: c.label,
    })),
);

// Shown only while the setting it depends on is so
const shown = (setting: Setting) => holds(setting.when, props.step.config);

// A template of HTML -- or one while another setting says so, as an
// email's message written in HTML -- is previewed beside it
const isHtml = (setting: Setting) =>
    setting.type === 'html' ||
    (!!setting.html && holds(setting.html, props.step.config));
const workflowRef = computed(
    () =>
        (page.props as { workflow?: { ref_id?: string } }).workflow?.ref_id ??
        null,
);

const zones: string[] =
    typeof Intl.supportedValuesOf === 'function'
        ? Intl.supportedValuesOf('timeZone')
        : [];
</script>

<template>
    <aside
        class="bg-background relative flex min-h-0 flex-col"
        :class="[
            compact ? 'flex-1' : 'shrink-0 border-l',
            { 'taking-data': dragging },
        ]"
        :style="compact ? undefined : { width: `${bounded(width)}px` }"
        data-step-settings
    >
        <Tip
            v-if="!compact"
            text="Drag to resize, double-click for its usual width"
        >
            <div
                class="hover:bg-primary active:bg-primary absolute inset-y-0 -left-px z-10 w-1 cursor-col-resize transition-colors"
                aria-label="Drag to resize, double-click for its usual width"
                data-resize-settings
                @pointerdown.prevent="startResize"
                @dblclick="width = USUAL_WIDTH"
            />
        </Tip>
        <StepSettingsHead
            :step="step"
            :type="type"
            :data-shown="dataShown"
            :compact="compact"
            @show-data="emit('showData')"
            @close="emit('close')"
        />

        <div class="flex-1 space-y-5 overflow-x-hidden overflow-y-auto p-4">
            <ul
                v-if="problems.length"
                class="border-destructive/30 bg-destructive/5 text-destructive space-y-1 rounded-lg border p-3 text-xs"
                data-settings-problems
            >
                <li
                    v-for="problem in problems"
                    :key="problem"
                    class="flex gap-1.5"
                >
                    <CircleAlert class="mt-px size-3.5 shrink-0" />
                    {{ problem }}
                </li>
            </ul>

            <div class="grid grid-cols-1 gap-2">
                <Label for="step-label">Name</Label>
                <Input
                    id="step-label"
                    :model-value="step.label"
                    :disabled="!editable"
                    maxlength="80"
                    @update:model-value="
                        emit('update', { label: String($event) })
                    "
                />
            </div>

            <template
                v-for="setting in (type?.config ?? []).filter(shown)"
                :key="setting.name"
            >
                <!-- Named values -->
                <NamedValues
                    v-if="setting.type === 'fields'"
                    :setting="setting"
                    :fields="fields(setting)"
                    :editable="editable"
                    :config="step.config"
                    :columns="columns"
                    :table="!!table"
                    :samples="samples"
                    :workflow="workflowRef"
                    @update="set(setting, $event)"
                />

                <!-- From a list: a dropdown -->
                <SettingPick
                    v-else-if="PICKED.includes(setting.type)"
                    :setting="setting"
                    :step="step"
                    :options="options"
                    :columns="columns"
                    :editable="editable"
                    @set="set(setting, $event)"
                />

                <!-- A chat: chosen, or worked out while it runs -->
                <SettingRoom
                    v-else-if="setting.type === 'room'"
                    v-model:own="own[setting.name]"
                    :setting="setting"
                    :value="value(setting)"
                    :options="options"
                    :editable="editable"
                    @set="set(setting, $event)"
                />

                <!-- A Drive folder: chosen, or a path written out -->
                <SettingFolder
                    v-else-if="setting.type === 'folder'"
                    v-model:own="own[setting.name]"
                    :setting="setting"
                    :value="value(setting)"
                    :folders="options.folders"
                    :editable="editable"
                    @set="set(setting, $event)"
                />

                <!-- When: a usual time, or a cron line -->
                <SettingCron
                    v-else-if="setting.type === 'cron'"
                    v-model:own="own[setting.name]"
                    :setting="setting"
                    :value="value(setting)"
                    :zone="String(step.config.timezone ?? '')"
                    :workflow="workflowRef ?? undefined"
                    :step="step.id"
                    :editable="editable"
                    @set="set(setting, $event)"
                />

                <!-- A model, or a time zone: long lists, searched -->
                <div
                    v-else-if="['model', 'timezone'].includes(setting.type)"
                    class="grid grid-cols-1 gap-2"
                >
                    <Label>{{ setting.label }}</Label>
                    <ModelPicker
                        :model-value="String(value(setting) ?? '')"
                        :models="setting.type === 'model' ? models : zones"
                        :loading="setting.type === 'model' && loadingModels"
                        :none="
                            setting.type === 'model'
                                ? usualModel
                                    ? `${usualModel}'s usual model`
                                    : 'The usual model'
                                : `The app's own (${options.timezone})`
                        "
                        @update:model-value="set(setting, $event || null)"
                    />
                </div>

                <!-- A webhook's address -->
                <SettingHook
                    v-else-if="setting.type === 'token'"
                    :setting="setting"
                    :value="value(setting)"
                    :hooks="options.hooks"
                />

                <!-- A whole number -->
                <div
                    v-else-if="setting.type === 'number'"
                    class="grid grid-cols-1 gap-2"
                >
                    <Label :for="`setting-${setting.name}`">{{
                        setting.label
                    }}</Label>
                    <NumberField
                        :id="`setting-${setting.name}`"
                        :model-value="
                            value(setting) === null ||
                            value(setting) === undefined ||
                            value(setting) === ''
                                ? null
                                : Number(value(setting))
                        "
                        :label="setting.label"
                        :min="1"
                        nullable
                        compact
                        class="w-40"
                        :disabled="!editable"
                        @update:model-value="set(setting, $event)"
                    />
                </div>

                <!-- A formula: the shared formula box, worked out on the test data -->
                <div
                    v-else-if="setting.type === 'formula'"
                    class="grid grid-cols-1 gap-2"
                >
                    <Label :for="`setting-${setting.name}`">{{
                        setting.label
                    }}</Label>
                    <!-- An If's test: built in plain words, or as a formula -->
                    <ConditionField
                        v-if="
                            step.type === 'logic.if' &&
                            setting.name === 'condition'
                        "
                        :model-value="String(value(setting) ?? '')"
                        :options="workflowOptions(samples ?? [])"
                        :disabled="!editable"
                        test="workflow-condition"
                        @update:model-value="set(setting, String($event))"
                    >
                        <WorkflowFormulaBox
                            :id="`setting-${setting.name}`"
                            :model-value="String(value(setting) ?? '')"
                            kind="formula"
                            :rows="2"
                            :samples="samples"
                            :workflow="workflowRef"
                            :placeholder="setting.placeholder"
                            :disabled="!editable"
                            data-takes-data="formula"
                            @update:model-value="set(setting, String($event))"
                        />
                    </ConditionField>
                    <WorkflowFormulaBox
                        v-else
                        :id="`setting-${setting.name}`"
                        :model-value="String(value(setting) ?? '')"
                        kind="formula"
                        :samples="samples"
                        :workflow="workflowRef"
                        :placeholder="setting.placeholder"
                        :disabled="!editable"
                        data-takes-data="formula"
                        @update:model-value="set(setting, String($event))"
                    />
                </div>

                <!-- Plain text, on one line -->
                <div
                    v-else-if="setting.type === 'text'"
                    class="grid grid-cols-1 gap-2"
                >
                    <Label :for="`setting-${setting.name}`">{{
                        setting.label
                    }}</Label>
                    <Input
                        :id="`setting-${setting.name}`"
                        :model-value="String(value(setting) ?? '')"
                        class="text-xs"
                        :placeholder="setting.placeholder"
                        :disabled="!editable"
                        @update:model-value="set(setting, String($event))"
                    />
                </div>

                <!-- Libraries for code: those the admins added, each a switch -->
                <SettingLibraries
                    v-else-if="setting.type === 'libraries'"
                    :setting="setting"
                    :step="step"
                    :options="options"
                    :editable="editable"
                    @set="set(setting, $event)"
                />

                <!-- Code, a template, JSON or HTML: over several lines -->
                <SettingText
                    v-else
                    :setting="setting"
                    :value="value(setting)"
                    :editable="editable"
                    :html="isHtml(setting)"
                    :samples="samples"
                    :workflow="workflowRef"
                    :code-language="
                        String(step.config.language ?? 'javascript')
                    "
                    @set="set(setting, $event)"
                    @choose="choosing = setting"
                />

                <p
                    v-if="setting.help"
                    class="text-muted-foreground -mt-3 text-xs leading-relaxed"
                >
                    {{ setting.help }}
                </p>
            </template>

            <StepMore
                :step="step"
                :type="type"
                :editable="editable"
                :taken-keys="takenKeys"
                @update="emit('update', $event)"
            />
        </div>

        <DriveFileDialog
            :open="choosing !== null"
            :kind="choosing?.drive"
            :title="`${choosing?.label ?? 'A file'}, from the Drive`"
            description="The newest first. Its ref_id is filled in."
            @update:open="(open) => (open ? null : (choosing = null))"
            @pick="chosen"
        />

        <p
            v-if="editable && step.kept"
            class="text-muted-foreground flex items-start gap-1.5 border-t p-3 text-xs"
            data-step-kept-note
        >
            <Lock class="mt-px size-3.5 shrink-0" />
            The workflow is made around this step: set it up as you like, and
            add steps before or after it. It can't be taken away.
        </p>
        <div v-else-if="editable" class="flex gap-2 border-t p-3">
            <Button variant="outline" size="sm" @click="emit('duplicate')">
                <Copy /> Duplicate
            </Button>
            <Button
                variant="ghost"
                size="sm"
                class="text-destructive hover:text-destructive ml-auto"
                data-remove-step
                @click="emit('remove')"
            >
                <Trash2 /> Remove
            </Button>
        </div>
    </aside>
</template>

<style scoped>
/* While a part of the test data is dragged, where it may go */
.taking-data :deep([data-takes-data]:not(:disabled)) {
    outline: 1.5px dashed var(--primary);
    outline-offset: 1px;
}
</style>
