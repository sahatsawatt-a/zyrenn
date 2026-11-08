<script setup lang="ts">
import { Check, Copy, Cpu } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import FoldSection from '@/components/common/FoldSection.vue';
import Tip from '@/components/common/Tip.vue';
import { Button } from '@/components/ui/button';
import TicketPick from '@/features/tickets/components/TicketPick.vue';
import type { Rig } from '../../rig';
import { UNO_PINS, pinNeeds, pinProblems, sketchOf } from '../arduino';
import type { ProgramState } from '../useProgram';

// The same program as an Arduino sketch for an Uno (#153): the pins each
// part is wired to, changeable, then the sketch to copy -- and a check that
// it compiles, on the app's own Arduino compiler.
const props = defineProps<{
    program: ProgramState;
    rig: Rig;
    title: string;
    /** The design, so a circuit running the sketch drives its twin. */
    robot: string | null;
    editable: boolean;
}>();

const sketch = computed(() =>
    sketchOf({
        title: props.title,
        rig: props.rig,
        compiled: props.program.compiled.value,
        pins: props.program.pins.value,
        robot: props.robot,
    }),
);
const needs = computed(() => pinNeeds(props.rig));
const problems = computed(() =>
    pinProblems(props.rig, props.program.pins.value),
);
const PIN_OPTIONS = UNO_PINS.map((pin) => ({
    value: pin,
    label: /^\d/.test(pin) ? `D${pin}` : pin,
}));

const pinsOpen = ref(false);

const copied = ref(false);
const copy = async () => {
    await navigator.clipboard.writeText(sketch.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
};

type Checked = { ok: true } | { ok: false; lines: string[] };
const checking = ref(false);
const checked = ref<Checked | null>(null);
watch(sketch, () => (checked.value = null));
const check = async () => {
    checking.value = true;
    checked.value = null;

    try {
        const { compileSketch } = await import('@/features/circuits/arduino');
        const said = await compileSketch(sketch.value);
        checked.value =
            'hex' in said
                ? { ok: true }
                : {
                      ok: false,
                      lines: said.errors.map((error) =>
                          error.line
                              ? `Line ${error.line}: ${error.message}`
                              : error.message,
                      ),
                  };
    } catch (error) {
        checked.value = {
            ok: false,
            lines: [(error as Error).message],
        };
    } finally {
        checking.value = false;
    }
};
</script>

<template>
    <div class="space-y-2" data-test="robot-program-arduino">
        <FoldSection
            v-if="needs.length"
            v-model:open="pinsOpen"
            title="Pins"
            :hint="problems.length ? `${problems.length} to fix` : 'on an Uno'"
        >
            <ul class="space-y-1">
                <li
                    v-for="need in needs"
                    :key="`${need.part}-${need.role}`"
                    class="flex items-center justify-between gap-2 text-xs"
                >
                    <span class="min-w-0 truncate">
                        <span class="font-medium">{{ need.part }}</span>
                        <span class="text-muted-foreground">
                            · {{ need.label }}</span
                        >
                    </span>
                    <TicketPick
                        :model-value="
                            program.pins.value[need.part]?.[need.role] ?? ''
                        "
                        compact
                        :label="`${need.part} ${need.label}`"
                        :options="PIN_OPTIONS"
                        :disabled="!editable"
                        placeholder="none"
                        :data-test="`robot-pin-${need.part}-${need.role}`"
                        @update:model-value="
                            program.setPin(need.part, need.role, $event)
                        "
                    />
                </li>
            </ul>
        </FoldSection>
        <ul
            v-if="problems.length"
            class="text-destructive space-y-0.5 text-xs"
            role="alert"
        >
            <li v-for="problem in problems" :key="problem">{{ problem }}</li>
        </ul>

        <div class="flex flex-wrap items-center gap-1.5">
            <Button
                size="sm"
                variant="outline"
                class="gap-1.5"
                data-test="robot-program-copy"
                @click="copy"
            >
                <Check v-if="copied" />
                <Copy v-else />
                {{ copied ? 'Copied' : 'Copy the sketch' }}
            </Button>
            <Tip text="Compiles it for an Uno on the app’s Arduino compiler">
                <Button
                    size="sm"
                    variant="ghost"
                    class="gap-1.5"
                    :disabled="checking"
                    data-test="robot-program-compile"
                    @click="check"
                >
                    <Cpu />
                    {{ checking ? 'Checking…' : 'Does it compile?' }}
                </Button>
            </Tip>
        </div>
        <p
            v-if="checked?.ok"
            class="text-xs text-emerald-600 dark:text-emerald-400"
            data-test="robot-program-compiled"
        >
            It compiles for an Uno.
        </p>
        <ul
            v-else-if="checked"
            class="text-destructive space-y-0.5 text-xs"
            role="alert"
        >
            <li v-for="line in checked.lines" :key="line">{{ line }}</li>
        </ul>

        <pre
            class="bg-muted max-h-72 overflow-auto rounded p-2 font-mono text-[11px] leading-snug"
            data-test="robot-program-sketch"
            >{{ sketch }}</pre>
        <p class="text-muted-foreground text-xs">
            To try it on a circuit, paste it into its Uno’s sketch{{
                robot
                    ? ': its “// robot:” line ties the circuit to this design'
                    : ''
            }}. Servos on Servo, wheels on a motor driver such as an L298N.
        </p>
    </div>
</template>
