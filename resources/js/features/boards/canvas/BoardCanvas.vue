<script setup lang="ts">
import { PanelLeftOpen, PanelRightOpen } from '@lucide/vue';
import type { HocuspocusProvider } from '@hocuspocus/provider';
import { useElementSize, useMediaQuery } from '@vueuse/core';
import type Konva from 'konva';
import type { Ref } from 'vue';
import type * as Y from 'yjs';
import { computed, onMounted, provide, ref, useTemplateRef, watch } from 'vue';
import PickOrAdd from '@/components/common/PickOrAdd.vue';
import Tip from '@/components/common/Tip.vue';
import type { PrototypeSettings } from '@/features/prototypes/devices';
import type { ProjectTable } from '../inspector/play/tables';
// Imported into the page rather than installed with app.use(VueKonva): the
// plugin would put every Konva shape in the main bundle for one demo.
import { Layer, Stage, Transformer } from 'vue-konva';
import MediaPickerDialog from '@/components/media/MediaPickerDialog.vue';
import MediaViewer from '@/components/media/MediaViewer.vue';
import CircuitTextDialog from '../circuit/CircuitTextDialog.vue';
import { useBoardCircuit } from '../circuit/useBoardCircuit';
import BreadboardPanel from '@/features/circuits/BreadboardPanel.vue';
import { useBench } from '@/features/circuits/useBench';
import { ZOOM } from '@/features/circuits/zoom';
import TroubleMarks from '@/features/circuits/TroubleMarks.vue';
import PartReadingTip from '@/features/circuits/PartReadingTip.vue';
import GuideMarks from '@/features/circuits/GuideMarks.vue';
import NetMarks from '@/features/circuits/NetMarks.vue';
import { circuitTool } from '@/features/circuits/boardTools';
import { KINDS, kindOf } from '../kinds';
import PartInspector from '@/features/circuits/PartInspector.vue';
import type { GuideStep } from '@/features/circuits/guide';
import type { Deck } from '../deck/deck';
import { provideDeck, slidesRestyled } from '../deck/deck';
import PresentControls from '../deck/PresentControls.vue';
import { BUILD_HIDDEN } from '../deck/useBuild';
import { ERASING } from '../model/erase';
import { FADE, useShow } from '../deck/useShow';
import { useSwipe } from '../deck/useSwipe';
import BoardFormulae from '../drawing/BoardFormulae.vue';
import BoardNode from '../drawing/BoardNode.vue';
import { provideBoardTheme } from '../drawing/useBoardTheme';
import { useVideos } from '../drawing/useVideos';
import InspectorPanel from '../inspector/InspectorPanel.vue';
import { hopsOnTop } from '../model/connectors';
import { boundsOfAll } from '../model/geometry';
import { offSlide } from '../model/slides';
import type { Item, Tool } from '../model/items';
import { isTable } from '../model/schema';
import { isSketched, sketchLook } from '../model/sketch';
import { restyled } from '../model/styles';
import { loadHandFonts } from '../drawing/fonts';
import { itemsOfShape } from '../model/myShapes';
import type { MyShape } from '../model/myShapes';
import PenOverlay from '../pen/PenOverlay.vue';
import { usePen } from '../pen/usePen';
import BoardBar from './BoardBar.vue';
import BoardOverlay from './BoardOverlay.vue';
import BoardPointers from './BoardPointers.vue';
import LinkBadges from './LinkBadges.vue';
import BoardVideoControls from './BoardVideoControls.vue';
import FrameMenu from './FrameMenu.vue';
import LayersPanel from './LayersPanel.vue';
import SaveShapeDialog from './SaveShapeDialog.vue';
import ShapeLibrary from './ShapeLibrary.vue';
import SlideNotesDialog from './SlideNotesDialog.vue';
import SlideTies from './SlideTies.vue';
import TemplateDialog from './TemplateDialog.vue';
import ZoomPill from './ZoomPill.vue';
import { useBoard } from './useBoard';
import { useBoardPointers, useBoardSync } from './useBoardSync';
import { useCamera } from './useCamera';
import { useCircuitEditing } from './useCircuitEditing';
import { useConnectorEnds } from './useConnectorEnds';
import { useConnectorRoutes } from './useConnectorRoutes';
import { useDrawing } from './useDrawing';
import { useFitOnOpen } from './useFitOnOpen';
import { useFrameMenu } from './useFrameMenu';
import { useGestures } from './useGestures';
import { useGrid } from './useGrid';
import { useLabelEditor } from './useLabelEditor';
import { useLayerDrags } from './useLayerDrags';
import { useMyShapes } from './useMyShapes';
import { useOnScreen } from './useOnScreen';
import { usePageHeight } from './usePageHeight';
import { usePanels } from './usePanels';
import { usePictures } from './usePictures';
import { usePlacing } from './usePlacing';
import { useSelectionActions } from './useSelectionActions';
import { useShapeSaving } from './useShapeSaving';
import { useRightPan } from './useRightPan';
import { useShortcuts } from './useShortcuts';
import { useSlides } from './useSlides';
import { useTransformer } from './useTransformer';
import { useVideoControls } from './useVideoControls';
import { useSpellcheck } from '@/composables/useSpellcheck';
import CadInspector from '@/features/cad/CadInspector.vue';
import type { CadSettings } from '@/features/cad/context';
import { LASER, provideCad } from '@/features/cad/context';
import PlanInspector from '@/features/floorplans/components/PlanInspector.vue';
import PlanSettingsPanel from '@/features/floorplans/components/PlanSettingsPanel.vue';
import PlanSide from '@/features/floorplans/components/PlanSide.vue';
import PlanTools from '@/features/floorplans/components/PlanTools.vue';
import { planOrder, providePlan } from '@/features/floorplans/context';
import type { PlanItem, PlanSettings } from '@/features/floorplans/model';
import {
    builtBy,
    isPlanKind,
    phaseOf,
    isWall,
    settingsOf,
    storeyOf,
} from '@/features/floorplans/model';
import PlanOverlay from '@/features/floorplans/PlanOverlay.vue';
import PlanUnder from '@/features/floorplans/PlanUnder.vue';
import { inRoom } from '@/features/floorplans/geometry';
import {
    isZone,
    pieceOf,
    PLAN_PIECE,
    PLAN_WALKER,
} from '@/features/floorplans/furniture';
import HousePane from '@/features/houses/HousePane.vue';
import type { Where } from '@/features/houses/useHouseStage';
import { usePlanEditing } from '@/features/floorplans/usePlanEditing';
import { provideRoomTypes } from '@/features/floorplans/useRoomTypes';
import type { WallType } from '@/features/floorplans/usePlanEditing';

// The board editor: the canvas and everything laid over it. What each part
// does lives in its own composable or component; this joins them up.

// Labels are checked unless the person turned spelling off (Settings → Appearance)
const spellcheck = useSpellcheck();

const props = withDefaults(
    defineProps<{
        // What to open the board with; nothing means the sample board
        items?: Item[] | null;
        title?: string;
        // Shown beside the title, e.g. "Saved 2 minutes ago"
        status?: string;
        // Drawn on live with others (useShared): the board is the shared document
        shared?: {
            document: Y.Doc;
            provider: HocuspocusProvider;
            me: { name: string; color: string };
            synced: Ref<boolean>;
        } | null;
        // Draws one frame as a picture, on the server: given, a right-click
        // on a frame offers to save it. The demo board is saved nowhere, so
        // there is nothing for the server to draw and no menu.
        pictureOfFrame?: ((frame: Item) => Promise<File>) | null;
        // The deck its frames make: one look, and what every slide says;
        // and whether it can be changed yet (shared, once it has arrived)
        deck?: Deck | null;
        deckReady?: boolean;
        // The presenter's window: where it opens, and the channel it hears
        // the show on. The demo board has none.
        presenter?: { url: string; channel: string } | null;
        // The board, for shapes of one's own to be kept from it and put on
        // it; and the project it is in, when its people may share one. The
        // demo board is kept nowhere and has none.
        myShapes?: { board: string; project: string | null } | null;
        // A prototype's settings, when the board is one: its screens are its
        // frames, and what is on them can go to another in Play
        prototype?: PrototypeSettings | null;
        // ...and its project's tables, its database in Play
        tables?: ProjectTable[];
        // A CAD board's sheet (#97): drawn to the millimetre, to be cut
        cad?: CadSettings | null;
        // A circuit (features/circuits): a breadboard and parts to wire up and run
        circuit?: boolean;
        // A floor plan's settings (#140): a house drawn to scale, storey by
        // storey (features/floorplans)
        plan?: Partial<PlanSettings> | null;
        // Whether this person may change it: a floor plan's tools are put
        // away for someone only looking
        editable?: boolean;
        // The board's ref: a floor plan's 3D keeps where its view was by it
        refId?: string | null;
        // Which kind of board it is, by name
        kind?: string;
    }>(),
    {
        items: null,
        title: '',
        status: '',
        shared: null,
        pictureOfFrame: null,
        deck: null,
        deckReady: true,
        presenter: null,
        myShapes: null,
        prototype: null,
        tables: () => [],
        cad: null,
        circuit: false,
        plan: null,
        editable: true,
    },
);

// A CAD board: everything drawn on it hears so (features/cad/context)
provideCad(computed(() => props.cad));

const emit = defineEmits<{
    change: [Item[]];
    deck: [Deck | null];
    changeKind: [kind: 'board' | 'presentation'];
    // A floor plan's settings changed: its storeys, the roof...
    plan: [changes: Partial<PlanSettings>];
    // The house in 3D beside the plan, shown or put away
    house: [shown: boolean];
}>();

const board = useBoard(props.items);

// ------------------------------------------------------------- Floor plan
// A house drawn to scale (#140): the storey drawn on, and what every piece of
// the plan hears -- the walls' outlines, the rooms they close -- worked out
// once for the board (features/floorplans)
const storey = ref(settingsOf(props.plan).storeys[0].id);
// A plan built in phases, seen as it stands after one: later ones left out
const phase = ref<number | null>(null);
const phases = computed(() =>
    props.plan
        ? Math.max(1, ...board.items.value.map((item) => phaseOf(item)))
        : 1,
);
const planContext = props.plan
    ? providePlan(
          () => builtBy(board.items.value, phase.value),
          () => props.plan,
          storey,
      )
    : null;
// Another storey drawn: what was picked on the one left is let go of -- its
// handles would hang over pieces that are not there
watch(storey, (now) => {
    const kept = board.selected.value.filter((item) => {
        const on = storeyOf(item as PlanItem);

        return on === null || on === now;
    });

    if (kept.length !== board.selected.value.length) {
        board.select(kept.map((item) => item.id));
    }
});
const wallType = ref<WallType>('exterior');
const piece = ref('sofa-3');
const dimensions = ref(true);
const house = ref(false);
// A phone's screen: the house in 3D goes over the plan rather than beside it.
// Read from the window, not the canvas, which the 3D beside it narrows
const phone = useMediaQuery('(max-width: 767px)');
// Walking through the house in 3D: where, shown on the plan as it goes
const walker = ref<Where | null>(null);

const onWalk = (where: Where | null) => {
    walker.value = where;

    // Up or down the stairs, the plan follows to the storey walked on
    if (where && where.storey !== storey.value) {
        storey.value = where.storey;
    }
};

// A room picked on the plan: walking starts in it
const walkStart = computed(() => {
    const room = board.selected.value.find((item) => item.kind === 'room');

    return room
        ? { x: room.x + room.width / 2, y: room.y + room.height / 2 }
        : null;
});

// A circuit's white bench grows to hold its parts (features/circuits)
useBench(board, () => props.circuit);

// Light, or dark with the rest of the app: everything drawn below follows it
const theme = provideBoardTheme(() => board.items.value);
// ...and every slide has what the deck writes on it
const slideDecor = provideDeck(
    () => board.items.value,
    () => props.deck,
    () => props.title,
);

if (props.shared) {
    useBoardSync(board, props.shared.document, props.shared.synced);
}

// Anything that changes an item changes the board: one watcher rather than a
// call in every action, which is the same reason history takes snapshots.
watch(board.revision, () => emit('change', board.items.value));

// Where every line goes, round the items in its way, and which hops which
const { connectorPath, connectorLabel, hops } = useConnectorRoutes(board);

// Held to the space on screen, or the whole screen while presenting
const page = useTemplateRef<HTMLElement>('page');
const pageStyle = usePageHeight(page, () => presenting.value);

// ------------------------------------------------------------------ Canvas
const canvas = useTemplateRef<HTMLDivElement>('canvas');
const { width, height } = useElementSize(canvas);

const stageRef = useTemplateRef<{ getNode: () => Konva.Stage }>('stageRef');
const stage = () => stageRef.value?.getNode();

const camera = useCamera(stage, { width, height });

// ---------------------------------------------------- Everyone else's hand
const pointers = props.shared
    ? useBoardPointers(props.shared.provider, props.shared.me)
    : null;

// In a circuit, run: where the pointer is, for the reading of the part it
// is over (features/circuits)
const pointerOnBoard = ref<{ x: number; y: number } | null>(null);
// ...and the wiring guide's step shown, lit up on the board
const guideStep = ref<GuideStep | null>(null);

const onCanvasPointer = (event: PointerEvent) => {
    const box = canvas.value?.getBoundingClientRect();

    if (props.circuit && box && event.pointerType === 'mouse') {
        pointerOnBoard.value = camera.toBoard({
            x: event.clientX - box.left,
            y: event.clientY - box.top,
        });
    }

    if (pointers && box) {
        pointers.point(
            camera.toBoard({
                x: event.clientX - box.left,
                y: event.clientY - box.top,
            }),
        );
    }
};

const tool = ref<Tool>('select');

// A circuit shows what wiring a breadboard takes and nothing else of a
// board's: each kind has only the tools that help it (features/circuits)
const lean = computed(() => !!props.circuit);

// What this kind of board offers
const kindTools = computed(() => KINDS[kindOf(props)]);

watch(lean, (now) => {
    if (now && !circuitTool(tool.value)) {
        tool.value = 'select';
    }
});

// What the next shape is drawn with; recolouring a selection updates it too, so
// the toolbar always shows the colour you last worked in.
// On a CAD board, a new shape is a cut: a red line round nothing
const fillColour = ref(props.cad ? LASER.cut.fill : '#ffffff');
const strokeColour = ref(props.cad ? LASER.cut.stroke : '#0f172a');

const paintFill = (colour: string) => {
    fillColour.value = colour;
    board.paint(colour);
};

const paintStroke = (colour: string) => {
    strokeColour.value = colour;
    board.paintStroke(colour);
};

// ------------------------------------------------------------------ Panels
const { compact, sheet, panelOpen, layersOpen, uncovered } = usePanels(width);

const fitAll = ({ animate = false } = {}) =>
    camera.focus(boundsOfAll(board.items.value), {
        animate,
        padding: 48,
        inset: uncovered(),
    });

// -------------------------------------------------------------- Presenting
const {
    presenting,
    frameIndex,
    currentFrame,
    slideWindow,
    showFrame,
    fullScreen,
    enterFullScreen,
    startPresenting,
    stopPresenting,
    notesShown,
    openPresenter,
    addSlide,
    build,
    curtain,
    advance,
    retreat,
} = useShow({
    board,
    camera,
    width,
    height,
    screen: () => page.value,
    overview: (options) => fitAll(options),
    uncovered,
    tool,
    title: () => props.title,
    deck: () => props.deck,
    presenter: () => props.presenter,
    slideDecor,
    stage,
});

/** A click or tap while presenting: back on the screen's left half, on on its right. */
const pressedOnShow = (event: Konva.KonvaEventObject<MouseEvent>) => {
    const x = event.target.getStage()?.getPointerPosition()?.x;

    if (x !== undefined && x < width.value / 2) {
        retreat();
    } else {
        advance();
    }
};

// A swipe across the slide goes through the show, as a tap does
const swipe = useSwipe({
    on: () => presenting.value,
    next: () => advance(),
    back: () => retreat(),
});

// What a slide's animations keep hidden just now, where each item is drawn
provide(BUILD_HIDDEN, build.hidden);

const spaceHeld = ref(false);

// (Presenting, a drag is a swipe through the show, not a way round the board)
const panning = computed(() => spaceHeld.value && !presenting.value);

const stageConfig = computed(() => ({
    width: width.value || 1,
    height: height.value || 1,
    // While a tween runs it owns the transform; handing it these every frame
    // would fight it.
    ...(camera.animating.value
        ? {}
        : {
              scaleX: camera.scale.value,
              scaleY: camera.scale.value,
              x: camera.position.value.x,
              y: camera.position.value.y,
          }),
    draggable: panning.value,
}));

const gridStyle = useGrid({
    camera,
    cad: () => props.cad,
    presenting: () => presenting.value,
});

// -------------------------------------------------------- Connector endpoints
const {
    ENDPOINT,
    connectable,
    hoveredTarget,
    hoveredAnchor,
    draggingEnd,
    connectorLink,
    endpointHandles,
    showTarget,
    pinTo,
    onEndpointDragMove,
} = useConnectorEnds({
    board,
    camera,
    shapeAt: (point) => shapeAt(point),
    presenting,
    connectorPath,
});

const clearTarget = () => {
    hoveredTarget.value = null;
    hoveredAnchor.value = null;
};

// ------------------------------------------------------------ Text editing
// Before the transformer's watcher, which reads what is being typed the moment
// it is created.
const {
    editingId,
    editingItem,
    editorText,
    editorStyle,
    editorPlaceholder,
    editingChoices,
    chooseValue,
    startEditing,
    stopEditing,
    onItemDoubleClick,
} = useLabelEditor({
    board,
    camera,
    presenting,
    connectorPath,
    connectorLabel,
});

// --------------------------------------------------------------- Selection
const transformerRef = useTemplateRef<{ getNode: () => Konva.Transformer }>(
    'transformerRef',
);

useTransformer({
    board,
    transformer: () => transformerRef.value?.getNode(),
    stage,
    presenting,
    editingId,
    applyTransform: () => applyTransform(),
});

// ------------------------------------------------------- Pointer behaviour
const {
    draft,
    erasing,
    guides,
    marquee,
    shapeAt,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    cancelPointer,
    onItemDragStart,
    onItemDragMove,
    onItemDragEnd,
    snapWhileDragging,
    applyTransform,
    onWheel,
    onStageDragEnd,
    onItemClick,
} = useDrawing({
    board,
    camera,
    stage,
    tool,
    presenting,
    panning,
    fill: fillColour,
    stroke: strokeColour,
    pinTo: (item, point) => pinTo(item, point),
    showTarget: (point, over) => showTarget(point, over),
    clearTarget,
    startEditing: (id) => startEditing(id),
    connectorPath,
    // On a floor plan, only what is on the storey drawn: the others are not shown
    pickable: (item) => {
        const on = planContext ? storeyOf(item as PlanItem) : null;

        return on === null || on === storey.value;
    },
});
// The strokes the eraser is passing over show they are going
provide(ERASING, erasing);
// How far it is zoomed, for a part's trouble to stay readable (circuits)
provide(ZOOM, camera.scale);

// The vector pen: drawing a path a point at a time, and moving a path's
// points about once it is double-clicked
const pen = usePen({
    board,
    camera,
    stage,
    tool,
    fill: fillColour,
    stroke: strokeColour,
});

/** What was picked when the pointer last went down on the board. */
let selectionAtPress: string[] = [];

/**
 * The piece of furniture or the stair standing at a point on the storey
 * drawn, as turned as it is: the smallest of them, which is drawn on top.
 */
function pieceUnder(point: { x: number; y: number }): Item | null {
    return (
        painted.value
            .filter((item) => {
                if (
                    (item.kind !== 'furniture' && item.kind !== 'stair') ||
                    isZone(item) ||
                    item.hidden ||
                    item.locked
                ) {
                    return false;
                }

                // The point in the piece's own frame: it turns about its top left
                const turn = (-(item.rotation ?? 0) * Math.PI) / 180;
                const dx = point.x - item.x;
                const dy = point.y - item.y;
                const x = dx * Math.cos(turn) - dy * Math.sin(turn);
                const y = dx * Math.sin(turn) + dy * Math.cos(turn);

                return x >= 0 && x <= item.width && y >= 0 && y <= item.height;
            })
            .sort((a, b) => a.width * a.height - b.width * b.height)[0] ?? null
    );
}

/**
 * A floor plan's floor clicked, with nothing on it there: the room it is in
 * is picked -- not only by its name -- or, out of the rooms, the zone.
 */
function pickPlanFloor(event: Konva.KonvaEventObject<MouseEvent>): boolean {
    const node = stage();

    // The walker picked up: this tap is where it goes
    if (planContext && walkerHeld.value) {
        const at = node?.getPointerPosition();

        if (at) {
            walkFromHere(camera.toBoard(at));

            return true;
        }
    }

    // What the click landed on: the floor itself, or something lying over it
    // that is only an area -- a zone, a picture traced over -- which a click
    // goes through to the room under it (#188)
    const under =
        event.target === node
            ? null
            : (board.byId.value.get(
                  event.target
                      .findAncestor(
                          (one: Konva.Node) => board.byId.value.has(one.id()),
                          true,
                      )
                      ?.id() ?? '',
              ) ?? null);
    const through =
        event.target === node ||
        (!!under && (isZone(under) || under.kind === 'image'));
    const at = node?.getPointerPosition();
    const point = at ? camera.toBoard(at) : null;

    // A picked room's name clicked (not dragged) over a piece standing
    // there: the piece is what was meant -- its name only takes the pointer
    // while the room is picked, to be dragged
    if (planContext && tool.value === 'select' && under?.kind === 'room') {
        const piece = point ? pieceUnder(point) : null;

        if (!piece) {
            return false;
        }

        if (event.evt.shiftKey) {
            board.toggleInSelection(piece.id);
        } else {
            board.select([piece.id]);
        }

        return true;
    }

    if (!planContext || tool.value !== 'select' || !through || !point) {
        return false;
    }

    const room = planContext.shape.value.rooms
        .filter((one) => one.room && inRoom(point, one))
        .sort((a, b) => a.area - b.area)[0]?.room;

    // The room already picked: a second click goes on to what lies over its
    // floor there -- the zone or the picture -- picked as any item is when
    // it was clicked itself, else (a zone taking clicks only on its edge)
    // the smallest zone round the point
    // (as it was when the pointer went down: a press on the floor lets go
    // of the pick, to start a marquee)
    const roomPicked =
        !!room &&
        selectionAtPress.length === 1 &&
        selectionAtPress[0] === room.id;

    if (under && (!room || roomPicked)) {
        return false;
    }

    const inBox = (item: Item) =>
        point.x >= item.x &&
        point.x <= item.x + item.width &&
        point.y >= item.y &&
        point.y <= item.y + item.height;
    // A name in walls that don't close a room yet: picked by its own box
    const loose = room
        ? null
        : painted.value.find(
              (item) => item.kind === 'room' && !item.hidden && inBox(item),
          );
    const zone =
        (room && !roomPicked) || loose
            ? null
            : painted.value
                  .filter((item) => isZone(item) && !item.hidden && inBox(item))
                  .sort((a, b) => a.width * a.height - b.width * b.height)[0];
    // The board's own item, which knows whether it is locked
    const picked = board.byId.value.get(
        (roomPicked ? zone?.id : null) ??
            room?.id ??
            loose?.id ??
            zone?.id ??
            '',
    );

    if (!picked || picked.locked || picked.hidden) {
        return false;
    }

    if (event.evt.shiftKey) {
        board.toggleInSelection(picked.id);
    } else {
        board.select([picked.id]);
    }

    // ...and its panel opened, put away or not, to change it there
    panelOpen.value = true;

    return true;
}

// A floor plan's room types (#187): rooms kept to put on any plan, put down
// following their type or as copies; and walls lying on each other merged
const roomTypes = planContext
    ? provideRoomTypes({
          board,
          plan: planContext,
          boardRef: () => props.myShapes?.board ?? props.refId ?? null,
          editable: () => props.editable,
          fit: (item) => planEdit?.fit(item),
          picture: pictureOfBox,
          reach: () => 12 / camera.scale.value,
          forProject: () => !!props.myShapes?.project,
      })
    : null;

/** A part of the board as a small picture, as it is drawn now: a room type's card. */
function pictureOfBox(box: {
    x: number;
    y: number;
    width: number;
    height: number;
}) {
    const node = stage();

    if (!node) {
        return null;
    }

    const scale = camera.scale.value;
    const at = camera.position.value;
    const handles = transformerRef.value?.getNode();
    const shown = handles?.visible();

    try {
        handles?.visible(false);

        return node.toDataURL({
            x: box.x * scale + at.x,
            y: box.y * scale + at.y,
            width: box.width * scale,
            height: box.height * scale,
            pixelRatio: Math.min(2, 200 / Math.max(1, box.width * scale)),
            mimeType: 'image/png',
        });
    } catch {
        // A picture from elsewhere that taints the canvas: kept without one
        return null;
    } finally {
        handles?.visible(shown ?? true);
    }
}

// A floor plan drawn on: its walls drawn corner to corner, a room as a box,
// a door put on a wall, a wall dragged with what is joined to it
const planEdit = planContext
    ? usePlanEditing({
          board,
          camera,
          stage,
          tool,
          plan: planContext,
          editable: () => props.editable,
          piece,
          wallType,
          rooms: roomTypes
              ? {
                    armed: () => !!roomTypes.armed.value,
                    hover: roomTypes.hover,
                    put: roomTypes.put,
                    cancel: roomTypes.disarm,
                }
              : null,
      })
    : null;

watch([tool, piece], () => planEdit?.reset());

// A room type picked puts the plan's other tools away, and another tool
// picked puts the room type away
watch(
    () => roomTypes?.armed.value,
    (armed) => {
        if (armed && tool.value !== 'select') {
            tool.value = 'select';
        }
    },
);
watch(tool, (now) => {
    if (now !== 'select') {
        roomTypes?.disarm();
    }
});
onMounted(() => {
    if (roomTypes && props.editable) {
        void roomTypes.load();
    }
});

// A floor plan's tools, along the top between the panels: their names beside
// them with room to spare, under them when the panels leave less
const planBar = computed(() => {
    const open = uncovered();
    const room = Math.max(240, width.value - open.left - open.right - 32);

    return {
        room,
        centre: open.left + (width.value - open.left - open.right) / 2,
        stacked: room < 980,
    };
});

// Down a floor plan's left: the things to put in, picked first, or its layers
const planSide = ref<'things' | 'rooms' | 'layers'>(
    props.editable ? 'things' : 'layers',
);
// The Rooms tab left: a room type picked there is put away
watch(planSide, (tab) => {
    if (tab !== 'rooms') {
        roomTypes?.disarm();
    }
});

const toggleLibrary = () => {
    if (layersOpen.value && planSide.value === 'things') {
        layersOpen.value = false;

        return;
    }

    planSide.value = 'things';
    layersOpen.value = true;
};

/** A thing picked from the catalogue: the plan puts it down where clicked next. */
const choosePiece = (id: string) => {
    if (
        (tool.value === 'furniture' || tool.value === 'fence') &&
        piece.value === id
    ) {
        tool.value = 'select';

        return;
    }

    piece.value = id;
    // A fence or a hedge is drawn corner to corner with the fence tool
    tool.value = pieceOf(id)?.draw === 'run' ? 'fence' : 'furniture';
};

// The walker, dropped on a floor plan (or picked up, then a tap on it): the
// 3D opens beside the plan, walking from that spot
const walkerHeld = ref(false);
const walkDrop = ref<{
    x: number;
    y: number;
    storey: string;
    seq: number;
} | null>(null);

const walkFromHere = (at: { x: number; y: number }) => {
    walkerHeld.value = false;
    walkDrop.value = { ...at, storey: storey.value, seq: Date.now() };

    if (!house.value) {
        house.value = true;
        emit('house', true);
    }
};

/**
 * Something dropped on the board: a piece from a floor plan's catalogue goes
 * where it was let go, the walker walks from there; files are pictures, as
 * on any board.
 */
function onDrop(event: DragEvent) {
    const id = event.dataTransfer?.getData(PLAN_PIECE);
    const box = canvas.value?.getBoundingClientRect();

    if (event.dataTransfer?.getData(PLAN_WALKER) && planContext && box) {
        event.preventDefault();
        walkFromHere(
            camera.toBoard({
                x: event.clientX - box.left,
                y: event.clientY - box.top,
            }),
        );

        return;
    }

    if (id && planEdit && box) {
        event.preventDefault();
        planEdit.dropPiece(
            id,
            camera.toBoard({
                x: event.clientX - box.left,
                y: event.clientY - box.top,
            }),
        );

        return;
    }

    onDropFiles(event);
}

// The 3D opened or put away: the plan fitted again to the room it has now
watch(house, () => setTimeout(() => fitAll(), 60));

// The plan's pieces' boxes kept to their drawing, once it has opened: a plan
// made from a sample or a file has only rough ones for its doors
onMounted(() => {
    if (planEdit && props.editable) {
        planEdit.fitAll();
    }
});

// Which pointer that is, where there are several: a pen, the hand resting
// beside it, and the fingers that slide and pinch the board. While the
// vector pen is at work, it has the pointer instead -- and the floor plan,
// while one of its tools is out or one of its walls is pressed
const { onStagePointerDown, onStagePointerMove } = useGestures({
    stage,
    surface: canvas,
    camera,
    tool,
    panning,
    select: board.select,
    onPointerDown: (event) => {
        // What was picked as the press began, for a click on a plan's floor
        selectionAtPress = [...board.selection.value];

        return planEdit && !panning.value && planEdit.takes(event)
            ? planEdit.down(event)
            : pen.active() && !panning.value
              ? pen.down()
              : onPointerDown(event);
    },
    onPointerMove: (event) =>
        planEdit?.active()
            ? planEdit.move(event)
            : pen.active()
              ? pen.move()
              : onPointerMove(event),
    onPointerUp: () =>
        planEdit?.active()
            ? planEdit.up()
            : pen.active()
              ? pen.up()
              : onPointerUp(),
    cancelPointer,
});

// A double-click opens a path's points. While one is being drawn the pen
// tells a double-click itself, by a second click on the same point: two
// quick clicks in different places are two points
const onDouble = (event: Konva.KonvaEventObject<MouseEvent>) => {
    if (pen.drawing.value) {
        return;
    }

    const id = event.target
        .findAncestor(
            (node: Konva.Node) => board.byId.value.has(node.id()),
            true,
        )
        ?.id();

    if (id && tool.value === 'select' && pen.edit(id)) {
        return;
    }

    onDoubleClick(event);
};

// --------------------------------------------------- A frame, right-clicked
const { frameMenu, onContextMenu, openAt } = useFrameMenu({
    board,
    camera,
    stage,
    presenting,
    offered: () => true,
});

// ------------------------------------------------------ Slides laid out
// Kept laid out as the deck says, and the slide a selected item is
// animated on
const { keptArranged, arrangeSlides, keepArranged, selectedSlide, nameOf } =
    useSlides({
        board,
        deck: () => props.deck,
        setDeck: (deck) => emit('deck', deck),
        presenting,
        fitAll,
    });

// The right button held and dragged moves the board, as Space does; let go
// where it was pressed, it opens a frame's menu
const rightPan = useRightPan({ surface: canvas, camera, click: openAt });

// ------------------------------------------------------------------ Pictures
const {
    importing,
    importKind,
    startImport,
    imageFor,
    addSvg,
    addMermaid,
    onMediaPicked,
    onDropFiles,
} = usePictures({
    board,
    middleOfView: () =>
        camera.toBoard({ x: width.value / 2, y: height.value / 2 }),
    editingId,
});

// ------------------------------------------------------------------ Actions
const {
    pickLayer,
    askingNotes,
    removeSelection,
    resizeSelection,
    alignSelection,
    spaceSelection,
    nudgeSelection,
} = useSelectionActions({ board, camera, uncovered });

// ----------------------------------------------------------------- Circuits
const {
    benched,
    bench,
    pinDrives,
    knobs,
    pressed,
    drivePin,
    drivePins,
    turnKnob,
    hasCircuit,
    canWorkOut,
    showValues,
    worked,
    signals,
    turnSelection,
    onStagePress,
    onStageClick,
    onStageHover,
} = useBoardCircuit({
    board,
    tool,
    presenting,
    stage,
    // Presenting, a click on the screen's right half is the next click of
    // the show, on its left half back one -- but the end of a swipe is the
    // swipe's, and a tap is one click, not the tap and the click a phone's
    // browser makes of it after
    click: (event) =>
        presenting.value
            ? swipe.moved() || swipe.echo(event.evt) || pressedOnShow(event)
            : pickPlanFloor(event) || onClick(event),
});

const {
    partPicked,
    realOnly,
    layOutAgain,
    keepSketch,
    fixIt,
    litNet,
    circuitLook,
} = useCircuitEditing({
    board,
    camera,
    bench,
    circuit: () => props.circuit,
    presenting,
    pointer: pointerOnBoard,
    connectorPath,
});

const hasSchema = computed(() => board.items.value.some(isTable));

const writingCircuit = ref(false);
const choosingTemplate = ref(false);
const readingSchema = ref(false);

const { placeCircuit, placeTemplate } = usePlacing({
    board,
    camera,
    width,
    height,
    tool,
    uncovered,
});

// Shapes of one's own: kept from what is selected, and put down as one group
// in the middle of what is in view, as a template is
const myShapes = useMyShapes(props.myShapes?.board ?? null);
const shapeSaving = useShapeSaving({
    board,
    stage,
    transformer: () => transformerRef.value?.getNode(),
    shapes: myShapes,
});
const placeMyShape = (shape: MyShape) => placeTemplate(itemsOfShape(shape));

useShortcuts({
    board,
    tool,
    spaceHeld,
    editingId,
    stopEditing,
    presenting,
    advance,
    retreat,
    stopPresenting,
    removeSelection,
    turnSelection,
    nudgeSelection,
    offered: (wanted) => kindTools.value.offers(wanted),
});

const contentLayer = useTemplateRef<{ getNode: () => Konva.Layer }>(
    'contentLayer',
);
const overlayLayer = useTemplateRef<{ getNode: () => Konva.Layer }>(
    'overlayLayer',
);

// -------------------------------------------------------------------- Videos
// A hidden video is let go of, so it does not play on where nobody sees it
const videos = useVideos(
    computed(() => board.items.value.filter((item) => !item.hidden)),
    () => contentLayer.value?.getNode(),
);

const { onClick, onDoubleClick, expandVideo, videoBar } = useVideoControls({
    board,
    videos,
    camera,
    tool,
    presenting,
    onItemClick,
    onItemDoubleClick,
});

useLayerDrags({
    content: () => contentLayer.value?.getNode(),
    overlay: () => overlayLayer.value?.getNode(),
    endpoint: ENDPOINT,
    commit: board.commit,
    draggingEnd,
    clearTarget,
    onEndpointDragMove,
    onItemDragStart,
    onItemDragMove,
    onItemDragEnd,
});

useFitOnOpen({ width, height, camera, fitAll });

// What the item list looks like to the template, in paint order: what is in
// view or near it, and the shape being drawn on top
// Notes sitting beside their slide are the board's: not part of the show
const offSlideNotes = computed(() => offSlide(board.items.value));

const onScreen = useOnScreen({
    items: () =>
        presenting.value
            ? board.items.value.filter(
                  (item) => !offSlideNotes.value.has(item.id),
              )
            : board.items.value,
    camera,
    width,
    height,
    kept: () =>
        new Set(
            editingId.value
                ? [...board.selection.value, editingId.value]
                : board.selection.value,
        ),
    presenting,
    connectorPath,
});

const drawn = computed(() =>
    draft.value ? [...onScreen.value, draft.value.item] : onScreen.value,
);

// While an item is being edited the editor draws the only frame around it;
// its selected outline would sit just inside that as a second box.
const isSelected = (item: Item) =>
    board.selection.value.includes(item.id) && editingId.value !== item.id;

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

// ...drawn so the line that hops is over the one it hops, and a circuit's
// wires lit as it is run
const painted = computed(() => {
    const list = hopsOnTop(drawn.value, hops.value).map(circuitLook);

    // A floor plan: only the storey drawn on, its doors over its walls -- and
    // only what is built by the phase looked at
    return planContext
        ? planOrder(builtBy(list, phase.value), storey.value)
        : list;
});

// What is picked is all the plan's: its own section says it all
const planPicked = computed(
    () =>
        !!planContext &&
        board.selected.value.length > 0 &&
        board.selected.value.every((item) => isPlanKind(item.kind)),
);

/** A room with no name given one, where its name goes, to be typed over. */
const nameRoom = (at: { x: number; y: number }) => {
    board.commit();
    const label = board.makeItem('room', 0, 0);
    label.x = Math.round(at.x - label.width / 2);
    label.y = Math.round(at.y - label.height / 2);
    label.plan = { storey: storey.value, floor: 'tile', use: 'other' };
    board.items.value.push(label);
    board.select([label.id]);
};

/** A storey above the top one, with the outside walls of the one below if asked. */
const addStorey = (copyWalls: boolean) => {
    const settings = settingsOf(props.plan);
    const top = [...settings.storeys].sort(
        (a, b) => b.elevation - a.elevation,
    )[0];
    let number = settings.storeys.length;
    let id = `floor${number}`;

    while (settings.storeys.some((one) => one.id === id)) {
        id = `floor${++number}`;
    }

    emit('plan', {
        storeys: [
            ...settings.storeys,
            {
                id,
                name: `Floor ${settings.storeys.length + 1}`,
                elevation: top.elevation + top.height,
                height: top.height,
            },
        ],
    });

    if (copyWalls) {
        const below = board.items.value.filter(
            (item) =>
                isWall(item) &&
                item.plan.storey === top.id &&
                !!item.plan.exterior,
        );

        if (below.length) {
            board.commit();
            board.items.value.push(
                ...below.map((wall) => ({
                    ...wall,
                    id: board.makeItem('wall', 0, 0).id,
                    plan: { ...wall.plan, storey: id },
                })),
            );
        }
    }

    storey.value = id;
};

// For what the page puts beside it -- a prototype's screens bar goes to a
// screen and adds one -- the board and its camera
defineExpose({ board, camera, storey });
</script>

<template>
    <div
        ref="page"
        :style="pageStyle"
        class="flex min-h-0 flex-none flex-col overflow-hidden"
        :class="{ 'fixed inset-0 z-50 bg-black': presenting }"
    >
        <!-- One slim bar: what this is, where it stands, and what to do with it -->
        <BoardBar
            v-show="!presenting"
            v-model:show-values="showValues"
            v-model:reading-schema="readingSchema"
            :title="title"
            :status="status"
            :compact="compact"
            :items="board.items.value"
            :can-work-out="canWorkOut"
            :has-circuit="hasCircuit"
            :has-schema="hasSchema"
            :frame-count="board.frames.value.length"
            :prototype="!kindTools.slides"
            :lean="!kindTools.templates"
            :change-to="
                kindOf(props) === 'board'
                    ? 'presentation'
                    : kindOf(props) === 'presentation'
                      ? 'board'
                      : null
            "
            @change-kind="emit('changeKind', $event)"
            @templates="choosingTemplate = true"
            @add-slide="addSlide"
            @present="startPresenting"
        >
            <!-- The page's own, when it has them -->
            <template v-if="$slots.title" #title
                ><slot name="title"
            /></template>
            <template #actions><slot name="actions" /></template>
        </BoardBar>

        <!-- The board, and a floor plan's house in 3D beside it -->
        <div class="relative flex min-h-0 flex-1">
            <div
                ref="canvas"
                :data-zoom="Math.round(camera.scale.value * 100)"
                :data-pen="
                    pen.editing.value
                        ? 'editing'
                        : pen.drawing.value
                          ? 'drawing'
                          : undefined
                "
                @dragover.prevent
                @drop="onDrop"
                @pointerdown.capture="swipe.down"
                @pointerup.capture="swipe.up"
                @pointercancel.capture="swipe.cancel"
                @pointermove="onCanvasPointer"
                @pointerleave="
                    pointers?.point(null);
                    pointerOnBoard = null;
                "
                :data-camera="`${camera.position.value.x},${camera.position.value.y},${camera.scale.value}`"
                class="relative min-w-0 flex-1 overflow-hidden"
                :style="{ backgroundColor: presenting ? '#000' : theme.paper }"
                :class="{
                    'min-h-[420px]': !presenting,
                    'cursor-grab': panning,
                    'cursor-grabbing': rightPan.dragging.value,
                    'board-erasing': tool === 'eraser' && !panning,
                    'cursor-crosshair': walkerHeld,
                }"
                :data-tool="tool"
            >
                <div
                    class="pointer-events-none absolute inset-0"
                    :style="gridStyle"
                />

                <Stage
                    ref="stageRef"
                    :config="stageConfig"
                    @wheel="onWheel"
                    @dragmove="
                        onStageDragEnd /* the camera follows the board as it is dragged, not only once it is let go */
                    "
                    @dragend="onStageDragEnd"
                    @pointerdown="onStagePointerDown"
                    @pointermove="onStagePointerMove"
                    @click="onStageClick"
                    @tap="onStageClick"
                    @mousedown="onStagePress"
                    @touchstart="onStagePress"
                    @mouseover="onStageHover"
                    @mouseout="onStageHover"
                    @dblclick="onDouble"
                    @dbltap="onDouble"
                    @contextmenu="onContextMenu"
                >
                    <Layer ref="contentLayer">
                        <!-- A floor plan's rooms' floors, under everything -->
                        <PlanUnder v-if="planContext" />
                        <BoardNode
                            v-for="item in painted"
                            :key="item.id"
                            :item="item"
                            :selected="isSelected(item)"
                            :editing="editingId === item.id"
                            :can-drag="
                                !presenting &&
                                tool === 'select' &&
                                !spaceHeld &&
                                !pen.editing.value
                            "
                            :image="imageFor(item)"
                            :video="videos.videoFor(item)"
                            :playing="videos.isPlaying(item.id)"
                            :level="signals?.levels.get(item.id)"
                            :lit="signals?.lit.get(item.id)"
                            :reading="bench?.parts.get(item.id)"
                            :worked="
                                worked?.notes.get(item.id)?.text ??
                                worked?.wires.get(item.id)
                            "
                            :path-of="connectorPath"
                            :label-of="connectorLabel"
                            :hops="hops.get(item.id)"
                            :snap="snapWhileDragging"
                        />
                    </Layer>

                    <Layer ref="overlayLayer">
                        <!-- What is wrong on a breadboard, run: over the wires too -->
                        <TroubleMarks
                            v-if="bench && !presenting"
                            :items="board.items.value"
                            :parts="bench.parts"
                        />
                        <NetMarks v-if="litNet && !presenting" :net="litNet" />
                        <GuideMarks
                            v-if="props.circuit && guideStep && !presenting"
                            :items="board.items.value"
                            :step="guideStep"
                        />
                        <PartReadingTip
                            v-if="props.circuit && bench && !presenting"
                            :items="board.items.value"
                            :parts="bench.parts"
                            :at="pointerOnBoard"
                        />
                        <BoardOverlay
                            :connectable="connectable"
                            :aiming="
                                (tool === 'arrow' || draggingEnd) && !presenting
                            "
                            :hovered-target="hoveredTarget"
                            :hovered-anchor="hoveredAnchor"
                            :handles="endpointHandles"
                            :endpoint-name="ENDPOINT"
                            :guides="guides"
                            :marquee="marquee"
                            :scale="camera.scale.value"
                        />

                        <PenOverlay
                            :preview="pen.preview.value"
                            :scale="camera.scale.value"
                        />

                        <!-- A floor plan being drawn: walls' ends, lengths,
                             what is about to go down, the house's sizes -->
                        <PlanOverlay
                            v-if="planContext && planEdit && !presenting"
                            :plan="planContext"
                            :preview="planEdit.preview.value"
                            :handles="planEdit.handles.value"
                            :lengths="planEdit.lengths.value"
                            :scale="camera.scale.value"
                            :dimensions="dimensions"
                            :editable="editable"
                            :walker="
                                walker && walker.storey === storey
                                    ? walker
                                    : null
                            "
                            :ghost="roomTypes?.ghost.value ?? null"
                        />

                        <!-- The notes a slide has, while picked, and the handle
                             that makes one -->
                        <SlideTies
                            v-if="!presenting && kindTools.slides"
                            :items="board.items.value"
                            :selected="board.selected.value"
                            :by-id="board.byId.value"
                            :scale="camera.scale.value"
                            @belong="board.belongTo"
                        />

                        <!-- In a prototype: what goes somewhere in Play -->
                        <LinkBadges
                            v-if="props.prototype && !presenting"
                            :items="board.items.value"
                            :by-id="board.byId.value"
                            :scale="camera.scale.value"
                        />

                        <!-- The handles for resizing and turning, bound to
                             whatever is selected -->
                        <Transformer
                            ref="transformerRef"
                            :config="{
                                rotateEnabled: true,
                                resizeEnabled: !realOnly,
                                // Turning catches lightly at the quarter turns:
                                // square again, for any shape -- and a real
                                // part only turns by quarters
                                rotationSnaps: [0, 90, 180, 270],
                                rotationSnapTolerance: realOnly ? 45 : 6,
                                keepRatio: false,
                                borderStroke: '#6366f1',
                                anchorStroke: '#6366f1',
                                anchorSize: 8,
                            }"
                        />
                    </Layer>
                </Stage>

                <!-- Where the others' pointers are, in their colours -->
                <BoardPointers
                    v-if="pointers"
                    :pointers="pointers.pointers.value"
                    :scale="camera.scale.value"
                    :position="camera.position.value"
                />

                <!-- What the page lays over the board, placed as the camera has
                     it: a prototype's comment pins and missed taps -->
                <slot
                    name="overlay"
                    :scale="camera.scale.value"
                    :position="camera.position.value"
                />

                <BoardFormulae
                    :items="board.items.value"
                    :camera="camera"
                    :editing-id="editingId"
                />

                <BoardVideoControls
                    v-if="videoBar"
                    :video="videoBar.element"
                    :playing="videos.isPlaying(videoBar.item.id)"
                    :style="videoBar.style"
                    @toggle="videos.toggle(videoBar.item.id)"
                    @expand="expandVideo(videoBar.item)"
                />

                <!-- Typing happens in a real textarea laid over the canvas -->
                <!-- ...or a part's value chosen from those it comes in -->
                <div
                    v-if="editingChoices"
                    class="board-chooser"
                    :style="editorStyle"
                    data-test="value-chooser"
                >
                    <PickOrAdd
                        :model-value="editorText"
                        :options="editingChoices.options"
                        :adding="false"
                        :label="editingChoices.label"
                        start-open
                        class="h-full"
                        @update:model-value="chooseValue"
                        @closed="stopEditing(false)"
                    />
                </div>
                <textarea
                    v-else-if="editingItem"
                    ref="editor"
                    v-model="editorText"
                    :spellcheck="spellcheck"
                    class="board-editor"
                    :style="[{ color: theme.inkOn(editingItem) }, editorStyle]"
                    :placeholder="editorPlaceholder"
                    :aria-label="editorPlaceholder || undefined"
                    data-test="text-editor"
                    @blur="stopEditing()"
                    @keydown.enter.exact.prevent="stopEditing()"
                />

                <!-- What a right-click on a frame offers, where it was clicked -->
                <FrameMenu
                    v-model="frameMenu"
                    :picture-of-frame="pictureOfFrame ?? undefined"
                    :kept="keptArranged"
                    @arrange="arrangeSlides"
                    @keep="keepArranged"
                />

                <!-- Slides about to go with notes of their own: those too? -->
                <SlideNotesDialog
                    v-model="askingNotes"
                    @delete="removeSelection"
                />

                <!-- A floor plan's own tools, along the top middle -->
                <div
                    v-if="planContext"
                    v-show="!presenting"
                    class="board-float board-tools -translate-x-1/2"
                    :class="compact ? 'top-14' : 'top-3'"
                    :style="{
                        left: compact ? '50%' : `${planBar.centre}px`,
                        maxWidth: `${planBar.room}px`,
                    }"
                >
                    <PlanTools
                        v-model:tool="tool"
                        v-model:storey="storey"
                        v-model:wall-type="wallType"
                        v-model:piece="piece"
                        v-model:dimensions="dimensions"
                        :house="house"
                        :library="layersOpen && planSide === 'things'"
                        v-model:phase="phase"
                        v-model:walker="walkerHeld"
                        :phases="phases"
                        @library="toggleLibrary"
                        :storeys="planContext.settings.value.storeys"
                        :editable="editable"
                        :compact="compact"
                        :stacked="planBar.stacked"
                        @update:house="
                            house = $event;
                            emit('house', $event);
                        "
                    />
                </div>

                <!-- The tools, along the bottom middle so the sides keep the panels -->
                <div
                    v-show="!presenting"
                    class="board-float board-tools bottom-3 left-1/2 -translate-x-1/2"
                >
                    <ShapeLibrary
                        :tool="tool"
                        :can-undo="board.canUndo.value"
                        :can-redo="board.canRedo.value"
                        @update:tool="tool = $event"
                        @add-picture="startImport('image')"
                        @add-video="startImport('video')"
                        :compact="compact"
                        :has-schema="hasSchema"
                        :kit-first="!!props.prototype"
                        :circuit="props.circuit"
                        :lean="lean"
                        :offers="kindTools.offers"
                        :pictures="kindTools.pictures"
                        :videos="kindTools.videos"
                        :templates="kindTools.templates"
                        @circuit-text="writingCircuit = true"
                        @templates="choosingTemplate = true"
                        :my-shapes="
                            props.myShapes ? myShapes.shapes.value : null
                        "
                        @library-open="myShapes.load()"
                        @place-shape="placeMyShape"
                        @rename-shape="myShapes.rename"
                        @remove-shape="myShapes.remove"
                        @schema="readingSchema = true"
                        @undo="board.undo"
                        @redo="board.redo"
                    />
                </div>

                <!-- The stack, grouped by frame, down the left; put away, it
                     leaves an icon in the corner to bring it back -->
                <div
                    v-show="!presenting && layersOpen"
                    class="board-float"
                    :class="compact ? 'board-sheet' : 'top-3 left-3'"
                >
                    <!-- A floor plan's: the things to put in it, and its
                         layers by zone and room -->
                    <PlanSide
                        v-if="planContext"
                        v-model:tab="planSide"
                        :items="board.items.value"
                        :selection="board.selection.value"
                        :storey="storey"
                        :shape="planContext.shape.value"
                        :armed="
                            tool === 'furniture' || tool === 'fence'
                                ? piece
                                : null
                        "
                        :editable="editable"
                        @choose="choosePiece"
                        @select="pickLayer"
                        @move="board.moveTo($event.id, $event.index)"
                        @toggle="board.toggle($event.id, $event.field)"
                        @close="layersOpen = false"
                    />
                    <LayersPanel
                        v-else
                        :items="board.items.value"
                        :selection="board.selection.value"
                        :kept="keptArranged"
                        @arrange="arrangeSlides"
                        @keep="keepArranged"
                        @select="pickLayer"
                        @move="board.moveTo($event.id, $event.index)"
                        @toggle="board.toggle($event.id, $event.field)"
                        @close="layersOpen = false"
                    />
                </div>

                <Tip
                    :text="
                        planContext
                            ? 'Show things and layers'
                            : 'Show the layers'
                    "
                >
                    <button
                        v-show="!presenting && !layersOpen"
                        type="button"
                        class="board-pill board-corner top-3 left-3"
                        :aria-label="
                            planContext
                                ? 'Show things and layers'
                                : 'Show the layers'
                        "
                        data-test="layers-open"
                        @click="layersOpen = true"
                    >
                        <PanelLeftOpen class="size-4" />
                    </button>
                </Tip>

                <!-- A circuit built on a breadboard, running: its pins, knobs and warnings -->
                <BreadboardPanel
                    v-if="props.circuit && benched && bench && !presenting"
                    :class="{ 'is-compact': compact }"
                    :items="board.items.value"
                    :bench="bench"
                    :drives="pinDrives"
                    :turned="knobs"
                    :editable="true"
                    @drive="drivePin"
                    @drives="drivePins"
                    @knob="turnKnob"
                    @guide="guideStep = $event"
                    @relay="layOutAgain"
                    @sketch="keepSketch"
                    @fix="fixIt"
                />

                <!-- What is selected, and everything about it, down the right -->
                <div
                    v-show="!presenting && panelOpen"
                    class="board-float"
                    :class="compact ? 'board-sheet' : 'top-3 right-3 bottom-16'"
                >
                    <InspectorPanel
                        :plain="planPicked"
                        :hide-geometry="!!props.cad"
                        :no-slides="!kindTools.slides"
                        :no-sketch="!kindTools.sketch"
                        :no-restyle="!kindTools.restyle"
                        :lean="lean"
                        :selection="board.selected.value"
                        :fill="board.selected.value[0]?.fill ?? fillColour"
                        :stroke="
                            board.selected.value[0]?.stroke ?? strokeColour
                        "
                        :item-count="board.items.value.length"
                        :frame-count="board.frames.value.length"
                        :prototype="props.prototype"
                        :items="board.items.value"
                        :tables="props.tables"
                        :link="connectorLink"
                        :deck="deck"
                        :deck-ready="deckReady && !props.circuit && !props.cad"
                        :slide="selectedSlide"
                        :name-of="nameOf"
                        @animate="
                            (slide, steps) =>
                                board.updateEach(
                                    new Map([[slide, { build: steps }]]),
                                )
                        "
                        @preview="build.preview"
                        @deck="emit('deck', $event)"
                        @restyle-deck="
                            board.updateEach(
                                slidesRestyled(
                                    board.items.value,
                                    $event === undefined ? deck : $event,
                                ),
                            )
                        "
                        @paint="paintFill"
                        @paint-stroke="paintStroke"
                        @resize="resizeSelection"
                        @align="alignSelection"
                        @space="spaceSelection"
                        :grouped="!!board.selectionGroup.value"
                        :savable="!!props.myShapes"
                        @group="board.group"
                        @ungroup="board.ungroup"
                        @save-shape="shapeSaving.start"
                        @duplicate="board.duplicate"
                        @belong="
                            board.belongTo([...board.selection.value], $event)
                        "
                        @remove="removeSelection"
                        @reorder="board.reorder"
                        @update="board.updateSelected"
                        @restyle="board.updateEach"
                        @restyle-board="
                            board.updateEach(
                                restyled(
                                    board.items.value,
                                    $event.set,
                                    $event.style,
                                ),
                            )
                        "
                        :sketched="board.items.value.some(isSketched)"
                        @sketch="sketchBoard"
                        @turn="turnSelection"
                        @close="panelOpen = false"
                    >
                        <template v-if="props.cad" #top>
                            <CadInspector
                                :board="board"
                                :cad="props.cad"
                                :title="props.title"
                            />
                        </template>
                        <!-- A breadboard part picked: what it looks like, in 3D -->
                        <template v-else-if="planContext && planEdit" #top>
                            <PlanInspector
                                :board="board"
                                :plan="planContext!"
                                :put-walls="planEdit!.putWalls"
                                :fit="planEdit!.fit"
                            />
                        </template>
                        <template v-else-if="partPicked" #top>
                            <PartInspector
                                v-if="partPicked"
                                :item="partPicked"
                                :live="{
                                    reading: bench?.parts.get(partPicked.id),
                                    knob: knobs.get(partPicked.id),
                                    pressed: pressed.has(partPicked.id),
                                    on: !!partPicked.on,
                                }"
                            />
                        </template>
                        <template v-if="planContext" #idle>
                            <PlanSettingsPanel
                                :plan="planContext"
                                :items="board.items.value"
                                :editable="editable"
                                @settings="emit('plan', $event)"
                                @add-storey="addStorey"
                                @pick="board.select([$event])"
                                @name="nameRoom"
                            />
                        </template>
                    </InspectorPanel>
                </div>

                <Tip text="Show the panel">
                    <button
                        v-show="!presenting && !panelOpen"
                        type="button"
                        class="board-pill board-corner top-3 right-3"
                        aria-label="Show the panel"
                        data-test="panel-open"
                        @click="panelOpen = true"
                    >
                        <PanelRightOpen class="size-4" />
                    </button>
                </Tip>

                <!-- How close in, and the way back to everything -->
                <ZoomPill
                    v-show="!presenting && !(compact && sheet)"
                    :scale="camera.scale.value"
                    :compact="compact"
                    @zoom="
                        camera.zoomBy($event, { x: width / 2, y: height / 2 })
                    "
                    @fit="fitAll()"
                />

                <!-- Presenting, only the slide: the board round it in black -->
                <div
                    v-if="slideWindow"
                    class="pointer-events-none absolute"
                    :style="{
                        left: `${slideWindow.x}px`,
                        top: `${slideWindow.y}px`,
                        width: `${slideWindow.width}px`,
                        height: `${slideWindow.height}px`,
                        boxShadow: '0 0 0 100vmax #000',
                    }"
                    data-test="present-window"
                />

                <!-- A fade between slides goes through black -->
                <div
                    v-if="presenting"
                    class="pointer-events-none absolute inset-0 bg-black transition-opacity ease-in-out"
                    :style="{
                        opacity: curtain,
                        transitionDuration: `${FADE}ms`,
                    }"
                    data-test="present-curtain"
                    :data-build-playing="build.busy.value"
                />

                <!-- Presenting: the notes under the slide, and the way through -->
                <PresentControls
                    v-if="presenting"
                    v-model:notes-shown="notesShown"
                    :frame-index="frameIndex"
                    :count="board.frames.value.length"
                    :current-frame="currentFrame"
                    :can-open-presenter="!!presenter && !compact"
                    :full-screen="fullScreen"
                    :clicks-left="build.clicksLeft.value"
                    :clicks-done="Math.max(0, build.played.value - 1)"
                    @next="advance"
                    @back="retreat"
                    @presenter="openPresenter"
                    @full-screen="enterFullScreen"
                    @stop="stopPresenting"
                />
            </div>

            <!-- The house in 3D beside its plan, or over it on a phone -->
            <div
                v-if="planContext && house && !presenting"
                class="house-beside"
                :class="{ 'is-whole': phone }"
                data-own-keys
            >
                <HousePane
                    :items="builtBy(board.items.value, phase)"
                    :settings="props.plan ?? null"
                    :storey="storey"
                    :title="props.title"
                    :start-at="walkStart"
                    :drop-at="walkDrop"
                    :remember="props.refId ?? null"
                    @where="onWalk"
                />
            </div>
        </div>

        <MediaPickerDialog
            v-model:open="importing"
            :kind="importKind"
            destination="the board"
            allow-markup
            @insert="onMediaPicked"
            @markup="addSvg"
            @mermaid="addMermaid"
        />

        <CircuitTextDialog
            v-model:open="writingCircuit"
            @insert="placeCircuit"
        />

        <TemplateDialog
            v-model:open="choosingTemplate"
            @insert="placeTemplate"
        />

        <SaveShapeDialog
            v-if="props.myShapes"
            v-model:open="shapeSaving.open.value"
            :preview="shapeSaving.preview.value"
            :project="props.myShapes.project"
            :saving="shapeSaving.saving.value"
            @save="shapeSaving.save"
        />

        <MediaViewer />
    </div>
</template>

<style scoped>
.board-chooser {
    position: absolute;
    z-index: 20;
}
.board-editor {
    position: absolute;
    z-index: 20;
    padding: 0;
    margin: 0;
    /* The canvas's own font (Konva's default) and spacing, so a label
       doesn't rewrap the moment typing stops */
    font-family: Arial, sans-serif;
    font-weight: 600;
    line-height: 1.3;
    background: transparent;
    border: none;
    outline: 2px solid var(--primary);
    outline-offset: 2px;
    resize: none;
    overflow: hidden;
}

/* The canvas takes every touch itself: left to the browser, a finger or a
   pen drawing on it starts to scroll the page instead, and the stroke stops
   a few points in */
[data-camera] :deep(.konvajs-content) {
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;
}

/* Anything laid over the canvas: above the stage and the editors on it */
/* The eraser: a ring the size it reaches, for whoever is rubbing out */
.board-erasing,
.board-erasing :deep(canvas) {
    cursor:
        url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Ccircle cx='12' cy='12' r='10' fill='white' fill-opacity='.6' stroke='%23334155' stroke-width='1.5'/%3E%3C/svg%3E")
            12 12,
        cell;
}

.board-float {
    position: absolute;
    z-index: 30;
    display: flex;
    flex-direction: column;
    min-height: 0;
    max-height: calc(100% - 1.5rem);
}
.board-float > :deep(*) {
    min-height: 0;
    overflow-y: auto;
}
/* The layers scroll their list alone, under a heading that stays */
.board-float > :deep(.layers) {
    overflow: hidden;
}

/* The tools never run off the canvas: on a narrow one they are slid along */
.board-tools {
    max-width: calc(100% - 1rem);
}
.board-tools > :deep(*) {
    max-width: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
}

/* On a phone a panel comes up over the bottom of the board, as wide as it,
   clear of the tools */
.board-sheet {
    right: 0.5rem;
    bottom: 4rem;
    left: 0.5rem;
    max-height: min(55%, 24rem);
}
.board-sheet > :deep(*) {
    width: 100%;
}

.house-beside {
    position: relative;
    width: 50%;
    flex: none;
    border-left: 1px solid var(--border);
}
.house-beside.is-whole {
    position: absolute;
    inset: 0;
    /* below the plan's own tools, which put it away again */
    top: 6.25rem;
    z-index: 35;
    width: 100%;
    border-left: 0;
}

.board-corner {
    justify-content: center;
    width: 2.25rem;
    height: 2.25rem;
    color: var(--muted-foreground);
    cursor: pointer;
}
.board-corner:hover {
    color: var(--foreground);
}
</style>

<!-- What the pieces laid over the canvas share (ZoomPill, PresentControls),
     which a scoped style would not reach -->
<style>
.board-pill {
    position: absolute;
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0.25rem;
    background-color: var(--background);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: 0 4px 16px -4px rgb(15 23 42 / 0.14);
}

.board-zoom {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 1.75rem;
    min-width: 1.75rem;
    padding: 0 0.25rem;
    border-radius: var(--radius-md);
    cursor: pointer;
}
.board-zoom:hover:not(:disabled) {
    background-color: var(--muted);
}
.board-zoom.is-on {
    color: var(--primary);
}
.board-zoom:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}
</style>
