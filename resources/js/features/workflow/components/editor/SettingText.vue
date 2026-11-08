<script setup lang="ts">
import { HardDrive } from '@lucide/vue';
import { ref, useTemplateRef } from 'vue';
import CodeEditor from '@/components/common/CodeEditor.vue';
import JsonField from '@/components/formula/JsonField.vue';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import HtmlPreview from '@/features/workflow/components/editor/HtmlPreview.vue';
import PickOne from '@/features/workflow/components/editor/PickOne.vue';
import WorkflowFormulaBox from '@/features/workflow/components/editor/WorkflowFormulaBox.vue';
import { SNIPPETS } from '@/features/workflow/codeSnippets';
import {
    formulaNames,
    type Sample,
} from '@/features/workflow/composables/useTestData';
import { textBox } from '@/features/workflow/steps';
import type { Setting } from '@/features/workflow/types';

// A setting written over several lines: code as it is written, its lines
// unbroken; HTML in a code editor, previewed under it; or a template or
// JSON, which may name a file chosen from the Drive.

const props = defineProps<{
    setting: Setting;
    value: unknown;
    editable: boolean;
    // A template that is HTML (always, or while another setting says so)
    html: boolean;
    // What the test data gives each name, for a preview of its HTML
    samples?: Sample[];
    // The workflow it is in, for that preview
    workflow: string | null;
    // A Run code step's language, for its code's colours, names and snippets
    codeLanguage?: string;
}>();

const emit = defineEmits<{ set: [next: unknown]; choose: [] }>();

const text = () => String(props.value ?? '');

// Code: written in the shared code editor, coloured as its language, the
// test data's names offered as code, with pieces of code to start from
const codeBox = useTemplateRef<{ insert: (text: string) => void }>('codeBox');
const lang = () => (props.codeLanguage === 'python' ? 'python' : 'javascript');

const snippetPicks = ref(0);

function startFrom(at: number) {
    const snippet = SNIPPETS[lang()][at];
    snippetPicks.value++;

    if (snippet) {
        codeBox.value?.insert(snippet.code);
    }
}

const jsonProblem = (text: unknown) => {
    if (typeof text !== 'string' || text.trim() === '') {
        return '';
    }

    try {
        const parsed = JSON.parse(text);

        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? ''
            : 'A JSON object, in { }.';
    } catch {
        return 'Not valid JSON yet.';
    }
};
</script>

<template>
    <!-- Code: as it is written, its lines unbroken -->
    <div v-if="setting.type === 'code'" class="grid grid-cols-1 gap-2">
        <div class="flex items-center justify-between gap-2">
            <Label>{{ setting.label }}</Label>
            <div v-if="editable" class="w-48">
                <!-- An action, not a value: back to "Start from…" after each -->
                <PickOne
                    :key="snippetPicks"
                    :model-value="null"
                    :options="
                        SNIPPETS[lang()].map((snippet, at) => ({
                            value: String(at),
                            label: snippet.label,
                        }))
                    "
                    placeholder="Start from…"
                    label="Start from a piece of code"
                    test="code-snippet"
                    @update:model-value="
                        (picked) => picked !== null && startFrom(Number(picked))
                    "
                />
            </div>
        </div>
        <CodeEditor
            :id="`setting-${setting.name}`"
            ref="codeBox"
            :key="lang()"
            :model-value="text()"
            :language="lang()"
            :label="setting.label"
            :readonly="!editable"
            :names="formulaNames(samples ?? [])"
            :height="320"
            data-test="setting-code-editor"
            @update:model-value="emit('set', $event)"
        />
    </div>

    <!-- A template, or JSON -->
    <div v-else class="grid grid-cols-1 gap-2">
        <Label :for="`setting-${setting.name}`">{{ setting.label }}</Label>
        <!-- HTML: written in a code editor, previewed under it -->
        <CodeEditor
            v-if="html"
            :id="`setting-${setting.name}`"
            :model-value="text()"
            language="html"
            :label="setting.label"
            :readonly="!editable"
            :names="formulaNames(samples ?? [])"
            @update:model-value="emit('set', $event)"
        />
        <!-- A template: the shared formula box, its {{ }} worked out on the test data -->
        <WorkflowFormulaBox
            v-else-if="setting.type !== 'json'"
            :id="`setting-${setting.name}`"
            :model-value="text()"
            kind="template"
            :samples="samples ?? []"
            :workflow="workflow"
            :rows="3"
            :placeholder="setting.placeholder"
            :disabled="!editable"
            data-takes-data="template"
            @update:model-value="emit('set', $event)"
        />
        <!-- JSON: filled in as rows above its box, or written in it -->
        <JsonField
            v-else
            :model-value="text()"
            :disabled="!editable"
            :test="`setting-json-${setting.name}`"
            @update:model-value="emit('set', $event)"
        >
            <textarea
                :id="`setting-${setting.name}`"
                :value="text()"
                :rows="7"
                :class="textBox"
                data-takes-data="template"
                :placeholder="setting.placeholder"
                :disabled="!editable"
                spellcheck="false"
                @input="
                    emit('set', ($event.target as HTMLTextAreaElement).value)
                "
            />
        </JsonField>
        <p
            v-if="setting.type === 'json' && jsonProblem(value)"
            class="text-destructive text-xs"
        >
            {{ jsonProblem(value) }}
        </p>
        <HtmlPreview
            v-if="html && workflow"
            :workflow="workflow"
            :html="text()"
            :samples="samples ?? []"
            :editable="editable"
            :label="setting.label"
            @update="emit('set', $event)"
        />
        <Button
            v-if="setting.drive && editable"
            variant="outline"
            size="sm"
            class="justify-self-start"
            :data-choose-file="setting.name"
            @click="emit('choose')"
        >
            <HardDrive /> Choose from the Drive
        </Button>
    </div>
</template>
