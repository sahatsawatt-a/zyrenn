<template>
    <DiagramBlock v-bind="props" :kind="circuitKind" :redraw="turn">
        <template #actions>
            <button
                type="button"
                class="diagram-btn"
                :disabled="building || !props.node.textContent.trim()"
                title="A new circuit with these parts on a breadboard, wired as written, to run"
                data-test="circuit-to-breadboard"
                @click="toBreadboard"
            >
                Breadboard
            </button>
            <button
                v-if="offered"
                type="button"
                class="diagram-btn"
                :class="{ 'is-on': showing }"
                :aria-pressed="showing"
                :title="
                    showing
                        ? 'Hide the voltages and currents'
                        : 'Work the circuit out: the voltage on each wire, and the current through each part'
                "
                data-test="circuit-values"
                @click="toggle"
            >
                Values
            </button>
        </template>

        <!-- Each part's value, to set: the same as a click on it -->
        <template v-if="values.length" #controls>
            <div
                class="circuit-controls"
                contenteditable="false"
                data-test="circuit-parts"
            >
                <button
                    v-for="part in values"
                    :key="part.name"
                    type="button"
                    class="circuit-chip"
                    :class="{ 'is-tried': part.name in tried }"
                    :aria-label="`Set ${part.name}, ${part.label.toLowerCase()}: ${valueText(part.value, part.unit)}`"
                    :data-test="`circuit-part-${part.name}`"
                    @click="choose(part.name, $event.currentTarget as Element)"
                >
                    <span class="font-semibold">{{ part.name }}</span>
                    {{ valueText(part.value, part.unit) }}
                </button>
                <button
                    v-if="Object.keys(tried).length && !editable"
                    type="button"
                    class="circuit-reset"
                    data-test="circuit-reset"
                    @click="reset"
                >
                    Back to as written
                </button>
                <!-- A part's value, set where it is: stepped, typed or slid -->
                <Popover
                    :open="!!chosen"
                    @update:open="(open) => !open && close()"
                >
                    <PopoverAnchor v-if="anchor" :reference="anchor" />
                    <PopoverContent
                        v-if="chosen"
                        class="w-72 space-y-3 p-3"
                        :side-offset="6"
                        data-test="circuit-value"
                        @open-auto-focus.prevent
                    >
                        <p class="text-sm">
                            <span class="font-semibold">{{ chosen.name }}</span>
                            <span class="text-muted-foreground">
                                · {{ chosen.label }}</span
                            >
                        </p>
                        <div class="flex items-center gap-1.5">
                            <Button
                                variant="outline"
                                size="icon"
                                class="size-9 shrink-0"
                                :aria-label="`Less: ${chosen.name} down a step`"
                                data-test="circuit-value-down"
                                @click="step(-1)"
                            >
                                <Minus />
                            </Button>
                            <Input
                                :model-value="
                                    typing ??
                                    valueText(chosen.value, chosen.unit)
                                "
                                class="h-9 min-w-0 flex-1 text-center text-base font-medium"
                                :aria-label="`${chosen.name}'s value`"
                                data-test="circuit-value-input"
                                @update:model-value="typing = String($event)"
                                @keydown.enter.prevent="typed"
                                @blur="typed"
                            />
                            <Button
                                variant="outline"
                                size="icon"
                                class="size-9 shrink-0"
                                :aria-label="`More: ${chosen.name} up a step`"
                                data-test="circuit-value-up"
                                @click="step(1)"
                            >
                                <Plus />
                            </Button>
                        </div>
                        <RangeField
                            :model-value="stepAt"
                            :min="0"
                            :max="steps.length - 1"
                            :step="1"
                            :label="`${chosen.name}'s value`"
                            :format="false"
                            data-test="circuit-value-slider"
                            @update:model-value="slide"
                            @change="slid"
                        />
                        <!-- What it comes to, once the values are shown -->
                        <p
                            v-if="showing && chosenNote"
                            class="text-primary text-sm"
                            data-test="circuit-value-worked"
                        >
                            {{ chosenNote }}
                        </p>
                        <p
                            v-else-if="!editable"
                            class="text-muted-foreground text-xs"
                        >
                            Yours to try: the note keeps its own.
                        </p>
                    </PopoverContent>
                </Popover>
            </div>
        </template>
    </DiagramBlock>
</template>

<script setup lang="ts">
import { usePage } from '@inertiajs/vue3';
import { nodeViewProps } from '@tiptap/vue-3';
import { Minus, Plus } from '@lucide/vue';
import { computed, ref, shallowRef } from 'vue';
import RangeField from '@/components/common/RangeField.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Popover,
    PopoverAnchor,
    PopoverContent,
} from '@/components/ui/popover';
import {
    circuitExamples,
    exampleFor,
} from '@/features/boards/circuit/examples';
import type { DiagramKind } from '@/features/notes/lib/diagramKind';
import { svgFile } from '@/lib/svgImage';
import DiagramBlock from './DiagramBlock.vue';

// A circuit in a note, drawn from a few lines of text with the symbols and
// wires a board uses (features/boards/circuit). The block itself is
// DiagramBlock, as it is for Mermaid. A part's value is set where it is
// drawn: a click on it, or on its chip under the drawing.
const props = defineProps(nodeViewProps);

// A note's circuit is drawn larger than a board's, to be read at a glance
const NOTE_SCALE = 1.4;

// What it works with -- reading, solving, drawing -- comes with the first
// circuit block (lib/circuitEngine): it brings every part's record. Until
// then there is nothing to set, and the drawing waits for it.
type Engine = typeof import('@/features/notes/lib/circuitEngine');
const engine = shallowRef<Engine | null>(null);
const loadEngine = async () =>
    (engine.value ??= await import('@/features/notes/lib/circuitEngine'));
void loadEngine();

const valueText = (value: number, unit: string) =>
    engine.value?.valueText(value, unit) ?? '';

// ---------------------------------------------------------------- its values
// The circuit worked out -- the voltage on each wire, the current through
// each part -- and written on the drawing. The text says where a reader
// starts: "values" with them showing, "values hidden" with them kept back
// for a guess to be made first. Showing and hiding is each reader's own,
// and is not kept.
const asked = computed(() => {
    const read = engine.value?.parseCircuit(props.node.textContent);

    if (!read?.ok) {
        return { shown: false, hidden: false, driven: false };
    }

    const { circuit } = read;

    return {
        shown: circuit.values,
        hidden: circuit.valuesHidden,
        // Something to drive it: without, there is nothing to work out
        driven:
            circuit.parts.some((part) => part.symbol.source) ||
            circuit.nets.some((net) => net.kind === 'power'),
    };
});
// Offered where the text asks for values, or where there is anything to
// work out
const offered = computed(
    () => asked.value.shown || asked.value.hidden || asked.value.driven,
);
const chosenShowing = ref<boolean | null>(null);
const showing = computed(() => chosenShowing.value ?? asked.value.shown);
// Counted up for the drawing to be made again
const turn = ref(0);

const toggle = () => {
    chosenShowing.value = !showing.value;
    turn.value += 1;
};

// ------------------------------------------------------- setting a value
// Where the note can be changed, a value set is written into its text; where
// it can't, it is the reader's own to try -- the drawing and what it comes
// to follow it -- and is not kept. A slider being slid is tried as it goes,
// and written once let go.
const editable = computed(() => props.editor.isEditable);
const tried = ref<Record<string, number>>({});

const triedOn = (source: string, using: Engine | null = engine.value) =>
    using
        ? Object.entries(tried.value).reduce((text, [name, value]) => {
              const part = using
                  .partValues(text)
                  .find((each) => each.name === name);

              return part
                  ? using.withValue(text, name, value, part.unit)
                  : text;
          }, source)
        : source;

const shownSource = computed(() => triedOn(props.node.textContent));
const values = computed(
    () => engine.value?.partValues(shownSource.value) ?? [],
);

const write = (text: string) => {
    const pos = props.getPos();

    if (typeof pos !== 'number' || text === props.node.textContent) {
        return;
    }

    const { tr, schema } = props.editor.state;
    tr.replaceWith(
        pos + 1,
        pos + 1 + props.node.content.size,
        schema.text(text),
    );
    props.editor.view.dispatch(tr);
};

const set = (name: string, value: number, keep = true) => {
    const part = values.value.find((each) => each.name === name);

    if (!part || !(value > 0) || !engine.value) {
        return;
    }

    const rest = { ...tried.value };
    delete rest[name];

    if (editable.value && keep) {
        tried.value = rest;
        write(
            engine.value.withValue(
                props.node.textContent,
                name,
                value,
                part.unit,
            ),
        );
    } else {
        tried.value = { ...rest, [name]: value };
    }

    turn.value += 1;
};

const reset = () => {
    tried.value = {};
    turn.value += 1;
};

// The part whose value is open, and what it is anchored to: its chip, or
// the part on the drawing -- found again by its name each time, for each
// value set draws the drawing again
type Anchor =
    | Element
    | { getBoundingClientRect: () => DOMRect; contextElement?: Element };
const chosenName = ref<string | null>(null);
const anchor = ref<Anchor | null>(null);
const typing = ref<string | null>(null);
const chosen = computed(
    () => values.value.find((each) => each.name === chosenName.value) ?? null,
);

const choose = (name: string, at: Anchor) => {
    chosenName.value = name;
    anchor.value = at;
    typing.value = null;
};

const close = () => {
    chosenName.value = null;
    typing.value = null;
};

const steps = computed(() =>
    chosen.value && engine.value
        ? engine.value.valueSteps(chosen.value.unit, chosen.value.value)
        : [1],
);
const stepAt = computed(() => {
    const value = chosen.value?.value ?? 1;

    return steps.value.reduce(
        (best, each, at) =>
            Math.abs(Math.log(each / value)) <
            Math.abs(Math.log(steps.value[best] / value))
                ? at
                : best,
        0,
    );
});

const step = (by: 1 | -1) => {
    if (chosen.value && engine.value) {
        typing.value = null;
        set(
            chosen.value.name,
            engine.value.steppedValue(
                chosen.value.value,
                chosen.value.unit,
                by,
            ),
        );
    }
};

const slide = (at: number) =>
    chosen.value && set(chosen.value.name, steps.value[at], false);
const slid = (at: number) =>
    chosen.value && set(chosen.value.name, steps.value[at]);

// Typed as a value is written: "4.7k", "330", "9V"
const typed = () => {
    const value =
        typing.value === null
            ? null
            : (engine.value?.typedValue(typing.value) ?? null);

    if (chosen.value && value !== null) {
        set(chosen.value.name, value);
    }

    typing.value = null;
};

// What flows through the part open, and what is across it
const chosenNote = computed(() => {
    const using = engine.value;
    const read = using?.parseCircuit(shownSource.value);

    if (!using || !chosen.value || !read?.ok) {
        return '';
    }

    const { noteFor } = using;
    const solved = using.solveCircuit(read.circuit);
    const answer = solved.ok ? solved.parts.get(chosen.value.name) : undefined;
    const part = read.circuit.parts.find(
        (each) => each.name === chosen.value?.name,
    );

    if (!answer) {
        return '';
    }

    // Said in words here, where there is room: what each number is
    const source = !!part?.symbol.source;
    const [current, across] = noteFor(answer, source).split(' · ');

    if (
        !current ||
        answer.state === 'off' ||
        Math.abs(answer.current) < 1e-12
    ) {
        return noteFor(answer, source);
    }

    return [
        `${current} ${source ? 'flows out of it' : 'through it'}`,
        across ? `${across} across it` : '',
    ]
        .filter(Boolean)
        .join(', ');
});

// The circuit built on a breadboard, as a new circuit to wire and run --
// called after the note it was in
const page = usePage<{ note?: { title?: string } }>();
const building = ref(false);
const toBreadboard = async () => {
    const note = page.props.note?.title?.trim();

    building.value = true;
    const { buildCircuit, textOnBreadboard } = await loadEngine();
    buildCircuit(
        textOnBreadboard(shownSource.value),
        note ? `${note} on a breadboard` : 'Circuit from a note',
        () => (building.value = false),
    );
};

const circuitKind: DiagramKind = {
    name: 'circuit',
    title: 'Circuit',
    custom: 'Custom circuit',
    empty: 'Empty circuit — pick an example above or click to write one.',
    groups: [{ name: 'Examples', templates: circuitExamples }],
    detect: exampleFor,
    // Drawn in the note's own text colour, so it follows light and dark;
    // only the parts with a number to set are left to be clicked
    render: async (source) => {
        const using = await loadEngine();
        const tryOn = triedOn(source, using);
        const drawn = using.renderCircuit(tryOn, {
            values: showing.value,
            pickable: true,
            scale: NOTE_SCALE,
        });

        if (!drawn.ok) {
            return drawn;
        }

        const settable = new Set(
            using.partValues(tryOn).map((part) => part.name),
        );

        return {
            ok: true,
            svg: drawn.svg.replace(
                /<rect data-part="([^"]*)"[^>]*\/>/g,
                (rect, name: string) => (settable.has(name) ? rect : ''),
            ),
        };
    },
    image: async (source, type) => {
        // A file stands on its own: dark ink, white paper
        const using = await loadEngine();
        const drawn = using.renderCircuit(triedOn(source, using), {
            ink: '#0f172a',
            paper: '#ffffff',
            values: showing.value,
        });

        if (!drawn.ok) {
            throw new Error(drawn.error);
        }

        return svgFile(type, drawn.svg, drawn.width, drawn.height);
    },
    themed: false,
    // A click on a part with a number opens its value there
    pick: (event) => {
        const hit = (event.target as Element | null)?.closest?.('[data-part]');
        const name = hit?.getAttribute('data-part');

        if (!hit || !name || !values.value.some((each) => each.name === name)) {
            return false;
        }

        const block = hit.closest('.diagram-block') ?? hit;

        choose(name, {
            getBoundingClientRect: () =>
                (
                    block.querySelector(`[data-part="${CSS.escape(name)}"]`) ??
                    block
                ).getBoundingClientRect(),
            contextElement: block,
        });

        return true;
    },
};
</script>

<style scoped>
.diagram-btn.is-on {
    color: var(--primary);
    border-color: color-mix(in oklab, var(--primary) 45%, var(--border));
    background: color-mix(in oklab, var(--primary) 8%, var(--background));
}

/* A part that can be set shows it is there to click */
:deep(.circuit-picks rect) {
    cursor: pointer;
}
:deep(.circuit-picks rect:hover) {
    fill: color-mix(in oklab, var(--primary) 12%, transparent);
}

.circuit-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
    padding: 0.625rem 1rem 0.75rem;
    border-top: 1px solid var(--border);
    user-select: none;
}

.circuit-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.375rem;
    padding: 0.25rem 0.625rem;
    font-size: 0.8125rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    cursor: pointer;
}
.circuit-chip:hover {
    background-color: var(--muted);
}
.circuit-chip.is-tried {
    color: var(--primary);
    border-color: color-mix(in oklab, var(--primary) 45%, var(--border));
}

.circuit-reset {
    padding: 0.25rem 0.5rem;
    font-size: 0.75rem;
    color: var(--muted-foreground);
    cursor: pointer;
}
.circuit-reset:hover {
    color: var(--foreground);
}

@media print {
    .circuit-controls {
        display: none;
    }
}
</style>
