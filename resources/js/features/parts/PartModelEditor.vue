<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import CodeEditor from '@/components/common/CodeEditor.vue';
import { Button } from '@/components/ui/button';
import PartModel from '@/features/circuits/PartModel.vue';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import modelRoutes from '@/routes/parts/model';
import { sendChange } from './sendChange';

// A part's 3D design changed in place by an admin: its text, written with
// the part turning beside it as it will be drawn. Kept, it stands in for the
// design kept with the code, for everyone; "Back to built-in" puts it back.
const props = defineProps<{
    // The part: "bb_led", "system:aa_cell"
    name: string;
    title: string;
    // As it is now, and whether an admin has changed it
    source: string;
    changed: boolean;
}>();
const emit = defineEmits<{ close: [] }>();

const text = ref('');
const problem = ref('');
const busy = ref(false);

watch(
    () => props.name,
    () => {
        text.value = props.source;
        problem.value = '';
    },
    { immediate: true },
);

// What is wrong with it as written, by line, before it is sent
const wrong = computed(() => {
    const read = evaluateDesign(parseDesign(text.value));

    return read.problems[0]
        ? `Line ${read.problems[0].line}: ${read.problems[0].message}`
        : '';
});
const marks = computed(() =>
    evaluateDesign(parseDesign(text.value)).problems.map((each) => each.line),
);

const save = async () => {
    busy.value = true;
    problem.value =
        (await sendChange(
            modelRoutes.save(props.name),
            { title: props.title, source: text.value },
            `${props.title}: drawn so everywhere now.`,
        )) ?? '';
    busy.value = false;

    if (!problem.value) {
        emit('close');
    }
};

const reset = async () => {
    busy.value = true;
    problem.value =
        (await sendChange(
            modelRoutes.reset(props.name),
            null,
            `${props.title}: back to the built-in design.`,
        )) ?? '';
    busy.value = false;

    if (!problem.value) {
        emit('close');
    }
};
</script>

<template>
    <section class="space-y-3" data-test="model-editor">
        <div class="grid min-w-0 gap-3 md:grid-cols-2">
            <CodeEditor
                v-model="text"
                language="design"
                label="Its design"
                :height="360"
                :marks="marks"
                wrap
                data-test="model-editor-source"
            />
            <div class="aspect-[4/3] overflow-hidden rounded-lg border">
                <PartModel :source="text" />
            </div>
        </div>
        <p
            v-if="wrong || problem"
            class="text-destructive text-xs"
            data-test="model-editor-problem"
        >
            {{ problem || wrong }}
        </p>
        <footer class="flex flex-wrap justify-between gap-2">
            <Button
                v-if="changed"
                variant="outline"
                :disabled="busy"
                data-test="model-editor-reset"
                @click="reset"
            >
                Back to built-in
            </Button>
            <span v-else />
            <div class="flex gap-2">
                <Button variant="secondary" @click="emit('close')">
                    Cancel
                </Button>
                <Button
                    :disabled="busy || !!wrong || text === source"
                    data-test="model-editor-save"
                    @click="save"
                >
                    Save for everyone
                </Button>
            </div>
        </footer>
    </section>
</template>
