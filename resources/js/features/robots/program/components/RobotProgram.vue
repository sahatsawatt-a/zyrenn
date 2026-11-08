<script setup lang="ts">
import { usePage } from '@inertiajs/vue3';
import { Play, Square } from '@lucide/vue';
import { computed, defineAsyncComponent, ref } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import { Button } from '@/components/ui/button';
import type { Robot } from '../../useRobot';
import { examplesFor } from '../examples';
import type { ProgramExample } from '../examples';
import { useProgram } from '../useProgram';

// A robot's program as blocks (#153), in its panel: built from blocks, run
// on the robot here, written as an Arduino sketch. Kept with the design on
// its page; on the examples page, played with and not kept. Blockly comes
// only once the fold is opened.
const ProgramBlocks = defineAsyncComponent(() => import('./ProgramBlocks.vue'));
const ProgramArduino = defineAsyncComponent(
    () => import('./ProgramArduino.vue'),
);

const props = defineProps<{ robot: Robot; editable: boolean }>();

// The design it is kept with: the design page's, and nothing elsewhere
const page = usePage();
const design = computed(() => {
    const shown = page.props.design as
        | { ref_id?: string; title?: string }
        | undefined;

    return page.component === 'designs/Show' && shown?.ref_id
        ? { ref: shown.ref_id, title: shown.title ?? '' }
        : null;
});

const program = useProgram(
    props.robot,
    computed(() => design.value?.ref ?? null),
    computed(() => props.editable),
);
const rig = computed(() => props.robot.rig.value);
const examples = computed(() =>
    examplesFor(rig.value, props.robot.world.value),
);

const open = ref(false);
const arduinoOpen = ref(false);

// An example over blocks already there: asked first, in place
const asking = ref<ProgramExample | null>(null);
const startFrom = (example: ProgramExample) => {
    if (program.count.value > 1 && asking.value?.key !== example.key) {
        asking.value = example;

        return;
    }

    asking.value = null;
    program.stop();
    program.setBlocks(example.blocks);
};

const SAVED: Record<string, string> = {
    saving: 'Saving…',
    saved: 'Saved',
    failed: 'Couldn’t save',
    unread: 'Couldn’t load it: changes aren’t kept',
};
const hint = computed(() =>
    program.running.value
        ? 'running'
        : program.count.value
          ? `${program.count.value} blocks · run here or on an Arduino`
          : 'blocks, run here or on an Arduino',
);
</script>

<template>
    <FoldSection v-model:open="open" title="Program" :hint="hint">
        <div class="space-y-2" data-test="robot-program">
            <div class="flex flex-wrap items-center gap-1.5">
                <Button
                    v-if="!program.running.value"
                    size="sm"
                    class="gap-1.5"
                    :disabled="!program.compiled.value.body.length"
                    data-test="robot-program-run"
                    @click="program.start()"
                >
                    <Play /> Run
                </Button>
                <Button
                    v-else
                    size="sm"
                    variant="secondary"
                    class="gap-1.5"
                    data-test="robot-program-stop"
                    @click="program.stop()"
                >
                    <Square /> Stop
                </Button>
                <span
                    v-if="program.saveState.value"
                    class="text-muted-foreground ml-auto text-xs"
                    :class="{
                        'text-destructive': ['failed', 'unread'].includes(
                            program.saveState.value,
                        ),
                    }"
                    data-test="robot-program-saved"
                    >{{ SAVED[program.saveState.value] }}</span
                >
            </div>

            <div
                v-if="editable && examples.length"
                class="flex flex-wrap items-center gap-1 text-xs"
            >
                <span class="text-muted-foreground">Start from</span>
                <button
                    v-for="example in examples"
                    :key="example.key"
                    type="button"
                    class="hover:bg-accent rounded-full border px-2 py-0.5"
                    :data-test="`robot-program-example-${example.key}`"
                    @click="startFrom(example)"
                >
                    {{ example.label }}
                </button>
            </div>
            <div
                v-if="asking"
                class="bg-muted flex flex-wrap items-center gap-2 rounded-md p-2 text-xs"
                role="alert"
            >
                <span class="flex-1"
                    >“{{ asking.label }}” takes the place of these blocks.</span
                >
                <Button
                    size="sm"
                    variant="destructive"
                    data-test="robot-program-replace"
                    @click="startFrom(asking)"
                >
                    Replace them
                </Button>
                <Button size="sm" variant="ghost" @click="asking = null">
                    Keep mine
                </Button>
            </div>

            <ul
                v-if="
                    program.compiled.value.problems.length &&
                    program.count.value > 1
                "
                class="text-destructive space-y-0.5 text-xs"
                role="alert"
            >
                <li
                    v-for="problem in program.compiled.value.problems"
                    :key="problem"
                >
                    {{ problem }}
                </li>
            </ul>

            <ProgramBlocks
                v-if="program.loaded.value"
                :blocks="program.program.value.blocks"
                :rig="rig"
                :editable="editable"
                :running="program.current.value"
                @change="program.setBlocks($event)"
            />

            <div
                v-if="program.printed.value.length"
                class="bg-muted max-h-32 overflow-y-auto rounded p-2 font-mono text-[11px] leading-snug"
                aria-live="polite"
                data-test="robot-program-printed"
            >
                <div
                    v-for="(line, i) in program.printed.value"
                    :key="i"
                    class="break-words"
                >
                    {{ line }}
                </div>
            </div>

            <FoldSection
                v-model:open="arduinoOpen"
                title="As Arduino"
                hint="a sketch for an Uno"
            >
                <ProgramArduino
                    :program="program"
                    :rig="rig"
                    :title="design?.title || 'Robot'"
                    :robot="design?.ref ?? null"
                    :editable="editable"
                />
            </FoldSection>
        </div>
    </FoldSection>
</template>
