<script setup lang="ts">
import { CircuitBoard, TriangleAlert } from '@lucide/vue';
import { computed, ref } from 'vue';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    billOfMaterials,
    bomCsv,
    circuitText,
    readCircuit,
} from '@/features/boards/circuit/netlist';
import { truthTable } from '@/features/boards/circuit/logic';
import { spiceNetlist } from '@/features/boards/circuit/spice';
import { boardValues } from '@/features/boards/circuit/values';
import type { Item } from '@/features/boards/model/items';
import { copyToClipboard } from '@/lib/utils';
import { buildCircuit, drawDiagram } from '@/features/circuits/buildCircuit';
import { diagramText } from '@/features/circuits/toDiagram';
import { symbolOf } from '@/features/boards/circuit/symbols';
import { drawingOnBreadboard } from '@/features/circuits/fromDiagram';

// What the drawing says as a circuit: the parts to buy, which pins are joined
// to which, and anything that looks unfinished. Read from the symbols and
// wires on the board each time it is opened; nothing here is kept.
const props = defineProps<{
    items: Item[];
    // Whether there is anything on the board to work out (and it is asked for)
    values?: boolean;
    // The board's, for a circuit built from it to be called after
    title?: string;
}>();

// The drawing built on a breadboard, as a new circuit (features/circuits)
const building = ref(false);
const toBreadboard = () => {
    building.value = true;
    buildCircuit(
        drawingOnBreadboard(props.items),
        `${props.title?.trim() || 'Circuit'} on a breadboard`,
        () => (building.value = false),
    );
};

const open = ref(false);
const tab = ref<'parts' | 'nets' | 'truth' | 'values'>('parts');

// Only worked out while it is being looked at
const reading = computed(() => (open.value ? readCircuit(props.items) : null));

// Parts drawn as they look, on a breadboard: what it is as a diagram
const onBreadboard = computed(() =>
    props.items.some((item) => {
        const symbol = symbolOf(item.symbol);

        return !!symbol?.real && symbol.role !== 'breadboard';
    }),
);
const asText = () =>
    onBreadboard.value ? diagramText(props.items) : circuitText(reading.value!);
const drawing = ref(false);
const toDiagram = () => {
    drawing.value = true;
    drawDiagram(
        props.items,
        `${props.title?.trim() || 'Circuit'} as a diagram`,
        () => (drawing.value = false),
    );
};
const bom = computed(() =>
    reading.value ? billOfMaterials(reading.value) : [],
);

// What a logic circuit puts out for everything that can be put in
const truth = computed(() => (open.value ? truthTable(props.items) : null));

// The voltages and currents of what is drawn, as a table
const worked = computed(() =>
    open.value && props.values && tab.value === 'values'
        ? boardValues(props.items)
        : null,
);

const copy = async (text: string, what: string) => {
    try {
        await copyToClipboard(text);
        toast.success(`${what} copied`);
    } catch {
        toast.error('Couldn’t copy that.');
    }
};
</script>

<template>
    <Button
        variant="ghost"
        size="sm"
        title="Parts, nets and checks of the circuit drawn here"
        data-test="board-circuit"
        @click="open = true"
    >
        <CircuitBoard />
        Circuit
    </Button>

    <Dialog v-model:open="open">
        <DialogContent class="sm:max-w-xl" data-test="circuit-reading">
            <DialogHeader>
                <DialogTitle>Circuit</DialogTitle>
                <DialogDescription v-if="reading">
                    {{ reading.parts.length }} part{{
                        reading.parts.length === 1 ? '' : 's'
                    }}
                    · {{ reading.nets.length }} net{{
                        reading.nets.length === 1 ? '' : 's'
                    }}
                </DialogDescription>
            </DialogHeader>

            <template v-if="reading">
                <ul
                    v-if="reading.problems.length"
                    class="circuit-problems"
                    data-test="circuit-problems"
                >
                    <li v-for="problem in reading.problems" :key="problem">
                        <TriangleAlert class="mt-0.5 size-3.5 shrink-0" />
                        {{ problem }}
                    </li>
                </ul>

                <div class="circuit-tabs">
                    <button
                        type="button"
                        :class="{ 'is-on': tab === 'parts' }"
                        data-test="circuit-tab-parts"
                        @click="tab = 'parts'"
                    >
                        Parts
                    </button>
                    <button
                        type="button"
                        :class="{ 'is-on': tab === 'nets' }"
                        data-test="circuit-tab-nets"
                        @click="tab = 'nets'"
                    >
                        Nets
                    </button>
                    <button
                        v-if="truth"
                        type="button"
                        :class="{ 'is-on': tab === 'truth' }"
                        data-test="circuit-tab-truth"
                        @click="tab = 'truth'"
                    >
                        Truth table
                    </button>
                    <button
                        v-if="values"
                        type="button"
                        :class="{ 'is-on': tab === 'values' }"
                        data-test="circuit-tab-values"
                        @click="tab = 'values'"
                    >
                        Values
                    </button>
                </div>

                <div class="max-h-72 overflow-y-auto">
                    <table v-if="tab === 'parts'" class="circuit-table">
                        <thead>
                            <tr>
                                <th>Part</th>
                                <th>Value</th>
                                <th class="text-right">Qty</th>
                                <th>Designators</th>
                            </tr>
                        </thead>
                        <tbody data-test="circuit-parts">
                            <tr
                                v-for="row in bom"
                                :key="`${row.what}|${row.value}`"
                            >
                                <td>{{ row.what }}</td>
                                <td>{{ row.value || '—' }}</td>
                                <td class="text-right tabular-nums">
                                    {{ row.names.length }}
                                </td>
                                <td>{{ row.names.join(', ') }}</td>
                            </tr>
                            <tr v-if="!bom.length">
                                <td colspan="4" class="text-muted-foreground">
                                    No parts on this board yet.
                                </td>
                            </tr>
                        </tbody>
                    </table>

                    <table
                        v-else-if="tab === 'truth' && truth"
                        class="circuit-table circuit-truth"
                    >
                        <thead>
                            <tr>
                                <th v-for="name in truth.inputs" :key="name">
                                    {{ name }}
                                </th>
                                <th
                                    v-for="name in truth.outputs"
                                    :key="name"
                                    class="is-output"
                                >
                                    {{ name }}
                                </th>
                            </tr>
                        </thead>
                        <tbody data-test="circuit-truth">
                            <tr v-for="(row, index) in truth.rows" :key="index">
                                <td
                                    v-for="(level, column) in row.inputs"
                                    :key="`in-${column}`"
                                >
                                    {{ level }}
                                </td>
                                <td
                                    v-for="(level, column) in row.outputs"
                                    :key="`out-${column}`"
                                    class="is-output"
                                    :class="{ 'is-high': level === 1 }"
                                >
                                    {{ level ?? '?' }}
                                </td>
                            </tr>
                        </tbody>
                    </table>

                    <template v-else-if="tab === 'values' && worked">
                        <table class="circuit-table">
                            <thead>
                                <tr>
                                    <th>Part</th>
                                    <th class="text-right">Across</th>
                                    <th class="text-right">Through</th>
                                    <th class="text-right">Power</th>
                                </tr>
                            </thead>
                            <tbody data-test="circuit-values">
                                <tr
                                    v-for="row in worked.rows"
                                    :key="row.item"
                                    :class="{ 'is-over': row.warning }"
                                >
                                    <td class="font-medium">{{ row.name }}</td>
                                    <td class="text-right tabular-nums">
                                        {{ row.voltage }}
                                    </td>
                                    <td class="text-right tabular-nums">
                                        {{ row.current }}
                                    </td>
                                    <td class="text-right tabular-nums">
                                        {{ row.power }}
                                    </td>
                                </tr>
                                <tr v-if="!worked.rows.length">
                                    <td
                                        colspan="4"
                                        class="text-muted-foreground"
                                    >
                                        Nothing here was worked out.
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                        <ul
                            v-if="
                                worked.warnings.length || worked.problems.length
                            "
                            class="circuit-problems mt-2"
                            data-test="circuit-warnings"
                        >
                            <li
                                v-for="said in [
                                    ...worked.warnings,
                                    ...worked.problems,
                                ]"
                                :key="said"
                            >
                                <TriangleAlert
                                    class="mt-0.5 size-3.5 shrink-0"
                                />
                                {{ said }}
                            </li>
                        </ul>
                        <p
                            v-for="said in worked.assumed"
                            :key="said"
                            class="text-muted-foreground mt-2 text-xs"
                        >
                            {{ said }}
                        </p>
                    </template>

                    <table v-else class="circuit-table">
                        <thead>
                            <tr>
                                <th>Net</th>
                                <th>Joins</th>
                            </tr>
                        </thead>
                        <tbody data-test="circuit-nets">
                            <tr v-for="net in reading.nets" :key="net.name">
                                <td class="font-medium">{{ net.name }}</td>
                                <td>
                                    {{
                                        net.pins
                                            .map(
                                                (pin) =>
                                                    `${pin.part}.${pin.pin}`,
                                            )
                                            .join(', ')
                                    }}
                                </td>
                            </tr>
                            <tr v-if="!reading.nets.length">
                                <td colspan="2" class="text-muted-foreground">
                                    Nothing is wired yet: draw a connector from
                                    one pin to another.
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>

                <div class="flex flex-wrap justify-end gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        :disabled="!bom.length"
                        title="The parts list, for a spreadsheet"
                        data-test="circuit-copy-bom"
                        @click="copy(bomCsv(reading), 'Parts list')"
                        >Copy parts (CSV)</Button
                    >
                    <Button
                        variant="outline"
                        size="sm"
                        :disabled="!reading.parts.length"
                        title="A SPICE netlist, to check it in LTspice or ngspice"
                        data-test="circuit-copy-spice"
                        @click="copy(spiceNetlist(reading), 'SPICE netlist')"
                        >Copy as SPICE</Button
                    >
                    <Button
                        variant="outline"
                        size="sm"
                        :disabled="!reading.parts.length"
                        title="The circuit as text: paste it into a note's circuit block and it is drawn there"
                        data-test="circuit-copy-text"
                        @click="copy(asText(), 'Circuit text')"
                        >Copy as text</Button
                    >
                    <Button
                        v-if="onBreadboard"
                        variant="outline"
                        size="sm"
                        :disabled="!reading.parts.length || drawing"
                        title="A new board with this breadboard drawn as its diagram: each part as its symbol, wired as it is joined"
                        data-test="circuit-to-diagram"
                        @click="toDiagram"
                        >Draw as a diagram</Button
                    >
                    <Button
                        size="sm"
                        :disabled="!reading.parts.length || building"
                        :title="
                            onBreadboard
                                ? 'A new circuit with these parts laid out again on a breadboard, tidily'
                                : 'A new circuit with these parts on a breadboard, wired as drawn, to run'
                        "
                        data-test="circuit-to-breadboard"
                        @click="toBreadboard"
                        >{{
                            onBreadboard
                                ? 'Lay out again'
                                : 'Build on a breadboard'
                        }}</Button
                    >
                </div>
            </template>
        </DialogContent>
    </Dialog>
</template>

<style scoped>
.circuit-problems {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.5rem 0.625rem;
    font-size: 0.75rem;
    color: color-mix(in oklab, var(--destructive) 85%, var(--foreground));
    background-color: color-mix(in oklab, var(--destructive) 8%, transparent);
    border-radius: var(--radius-md);
}
.circuit-problems li {
    display: flex;
    gap: 0.375rem;
}

.circuit-tabs {
    display: flex;
    gap: 2px;
    padding: 2px;
    background-color: var(--muted);
    border-radius: var(--radius-md);
}
.circuit-tabs button {
    flex: 1;
    height: 1.75rem;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--muted-foreground);
    border-radius: var(--radius-sm);
    cursor: pointer;
}
.circuit-tabs button.is-on {
    color: var(--foreground);
    background-color: var(--background);
    box-shadow: 0 1px 2px rgb(15 23 42 / 0.08);
}

.circuit-table {
    width: 100%;
    font-size: 0.75rem;
    border-collapse: collapse;
}
.circuit-table th {
    padding: 0.25rem 0.5rem;
    font-size: 0.6875rem;
    font-weight: 600;
    text-align: left;
    color: var(--muted-foreground);
    border-bottom: 1px solid var(--border);
}
.circuit-truth th,
.circuit-truth td {
    width: 3rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
}
.circuit-table tr.is-over td {
    color: var(--destructive);
}

.circuit-truth .is-output {
    border-left: 1px solid var(--border);
}
.circuit-truth td.is-high {
    font-weight: 600;
    color: #15803d;
}
.circuit-table td {
    padding: 0.3125rem 0.5rem;
    vertical-align: top;
    border-bottom: 1px solid var(--border);
}
</style>
