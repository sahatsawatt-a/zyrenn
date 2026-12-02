<script setup lang="ts">
import type { CadSettings } from '@/features/cad/context';
import type { Live } from '@/features/circuits/motion';
import type { PlanContext } from '@/features/floorplans/context';
import type { PlanSettings } from '@/features/floorplans/model';
import type { usePlanEditing } from '@/features/floorplans/usePlanEditing';
import type { PrototypeSettings } from '@/features/prototypes/devices';
import type { Deck } from '../deck/deck';
import { slidesRestyled } from '../deck/deck';
import { loadHandFonts } from '../drawing/fonts';
import InspectorPanel from '../inspector/InspectorPanel.vue';
import type { ProjectTable } from '../inspector/play/tables';
import type { KindTools } from '../kinds';
import type { Alignment, Spacing } from '../model/alignment';
import type { Item } from '../model/items';
import type { ShapeOp } from '../model/outlines';
import { isSketched, sketchLook } from '../model/sketch';
import { restyled } from '../model/styles';
import {
    CadInspector,
    PartInspector,
    PlanInspector,
    PlanSettingsPanel,
} from './kindParts';
import type { useBoard } from './useBoard';

// What is selected, and everything about it, down the right of the board
// editor (BoardCanvas): the inspector, with a CAD sheet's, a floor plan's or
// a breadboard part's own section on top. What only changes the board's
// items is done here; the rest goes up to the editor.
const props = defineProps<{
    board: ReturnType<typeof useBoard>;
    kindTools: KindTools;
    title: string;
    // What the next shape is drawn with, shown while nothing says otherwise
    fill: string;
    stroke: string;
    lean: boolean;
    cad: CadSettings | null;
    prototype: PrototypeSettings | null;
    tables: ProjectTable[];
    deck: Deck | null;
    deckReady: boolean;
    // What a selected connector joins, the slide a selected item is on, and
    // what each item is called
    link?: string;
    slide: Item | null;
    nameOf: (id: string) => string;
    // Whether what is selected can be kept as a shape of one's own
    savable: boolean;
    // A floor plan's, when the board is one
    plan: {
        context: PlanContext;
        edit: ReturnType<typeof usePlanEditing>;
        // What is picked is all the plan's: its own section says it all
        picked: boolean;
        editable: boolean;
    } | null;
    // A breadboard part picked, and what it is doing on the circuit
    part: { item: Item; live: Live } | null;
}>();

const emit = defineEmits<{
    paint: [colour: string];
    paintStroke: [colour: string];
    resize: [
        change: {
            width?: number;
            height?: number;
            x?: number;
            y?: number;
            rotation?: number;
        },
    ];
    align: [how: Alignment];
    space: [how: Spacing];
    saveShape: [];
    shapeOp: [op: ShapeOp];
    remove: [];
    turn: [];
    close: [];
    deck: [Deck | null];
    preview: [slide: Item];
    // A floor plan's settings changed, a storey added, a room named
    plan: [changes: Partial<PlanSettings>];
    addStorey: [copyWalls: boolean];
    nameRoom: [at: { x: number; y: number }];
}>();

const board = props.board;

/**
 * The hand-drawn look put on, or taken off: what is selected, or the whole
 * board. The handwritten font is fetched first, so each label is measured
 * -- and a box hugging its words sized -- in the font it is drawn in.
 */
const sketchBoard = async (on: boolean, whole: boolean) => {
    const chosen = whole ? null : [...board.selected.value];

    if (on) {
        await loadHandFonts();
    }

    board.updateEach(sketchLook(board.items.value, chosen, on));
};
</script>

<template>
    <InspectorPanel
        :plain="!!plan?.picked"
        :hide-geometry="!!cad"
        :no-slides="!kindTools.slides"
        :no-sketch="!kindTools.sketch"
        :no-restyle="!kindTools.restyle"
        :lean="lean"
        :selection="board.selected.value"
        :fill="board.selected.value[0]?.fill ?? fill"
        :stroke="board.selected.value[0]?.stroke ?? stroke"
        :item-count="board.items.value.length"
        :frame-count="board.frames.value.length"
        :prototype="prototype"
        :items="board.items.value"
        :tables="tables"
        :link="link"
        :deck="deck"
        :deck-ready="deckReady"
        :slide="slide"
        :name-of="nameOf"
        @animate="
            (slide, steps) =>
                board.updateEach(new Map([[slide, { build: steps }]]))
        "
        @preview="emit('preview', $event)"
        @deck="emit('deck', $event)"
        @restyle-deck="
            board.updateEach(
                slidesRestyled(
                    board.items.value,
                    $event === undefined ? deck : $event,
                ),
            )
        "
        @paint="emit('paint', $event)"
        @paint-stroke="emit('paintStroke', $event)"
        @resize="emit('resize', $event)"
        @align="emit('align', $event)"
        @space="emit('space', $event)"
        :grouped="!!board.selectionGroup.value"
        :savable="savable"
        @group="board.group"
        @ungroup="board.ungroup"
        @save-shape="emit('saveShape')"
        @shape-op="emit('shapeOp', $event)"
        @duplicate="board.duplicate"
        @belong="board.belongTo([...board.selection.value], $event)"
        @remove="emit('remove')"
        @reorder="board.reorder"
        @update="board.updateSelected"
        @restyle="board.updateEach"
        @restyle-board="
            board.updateEach(
                restyled(board.items.value, $event.set, $event.style),
            )
        "
        :sketched="board.items.value.some(isSketched)"
        @sketch="sketchBoard"
        @turn="emit('turn')"
        @close="emit('close')"
    >
        <template v-if="cad" #top>
            <CadInspector :board="board" :cad="cad" :title="title" />
        </template>
        <template v-else-if="plan" #top>
            <PlanInspector
                :board="board"
                :plan="plan!.context"
                :put-walls="plan!.edit.putWalls"
                :fit="plan!.edit.fit"
            />
        </template>
        <!-- A breadboard part picked: what it looks like, in 3D -->
        <template v-else-if="part" #top>
            <PartInspector :item="part!.item" :live="part!.live" />
        </template>
        <template v-if="plan" #idle>
            <PlanSettingsPanel
                :plan="plan.context"
                :items="board.items.value"
                :editable="plan.editable"
                @settings="emit('plan', $event)"
                @add-storey="emit('addStorey', $event)"
                @pick="board.select([$event])"
                @name="emit('nameRoom', $event)"
            />
        </template>
    </InspectorPanel>
</template>
