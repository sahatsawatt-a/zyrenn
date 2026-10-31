<script setup lang="ts">
import { PanelLeftOpen, PanelRightOpen } from '@lucide/vue';
import type { HocuspocusProvider } from '@hocuspocus/provider';
import { useDebounceFn, useElementSize, useEventListener } from '@vueuse/core';
import Konva from 'konva';
import type { Ref } from 'vue';
import type * as Y from 'yjs';
import { computed, onMounted, provide, ref, useTemplateRef, watch } from 'vue';
import { toast } from 'vue-sonner';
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
import { symbolOf } from '../circuit/symbols';
import { useBoardCircuit } from '../circuit/useBoardCircuit';
import BreadboardPanel from '@/features/circuits/BreadboardPanel.vue';
import { useBench } from '@/features/circuits/useBench';
import { ZOOM } from '@/features/circuits/zoom';
import TroubleMarks from '@/features/circuits/TroubleMarks.vue';
import PartReadingTip from '@/features/circuits/PartReadingTip.vue';
import GuideMarks from '@/features/circuits/GuideMarks.vue';
import NetMarks from '@/features/circuits/NetMarks.vue';
import { netHoverOn, useNetHover } from '@/features/circuits/netHover';
import { boardToolsOn, circuitTool } from '@/features/circuits/boardTools';
import { laidOutAgain } from '@/features/circuits/layOutAgain';
import PartInspector from '@/features/circuits/PartInspector.vue';
import type { GuideStep } from '@/features/circuits/guide';
import type { Change } from '@/features/circuits/fixes';
import { partsBreak } from '@/features/circuits/breaking';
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
import {
    attachmentsOf,
    connectorHops,
    hopsOnTop,
    connectorPoints,
} from '../model/connectors';
import { boundsOf, boundsOfAll, overlaps } from '../model/geometry';
import { connectorRoutes } from '../model/routing';
import { groupKeys } from '../model/layers';
import { isConnector, nameOf as itemName } from '../model/items';
import {
    carriedBy,
    isAcross,
    movedBy,
    notesOf,
    offSlide,
} from '../model/slides';
import type { Across } from '../model/slides';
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
import { useConnectorEnds } from './useConnectorEnds';
import { useDrawing } from './useDrawing';
import { useFrameMenu } from './useFrameMenu';
import { useGestures } from './useGestures';
import { useLabelEditor } from './useLabelEditor';
import { useMyShapes } from './useMyShapes';
import { useOnScreen } from './useOnScreen';
import { usePanels } from './usePanels';
import { usePictures } from './usePictures';
import { usePlacing } from './usePlacing';
import { useShapeSaving } from './useShapeSaving';
import { useRightPan } from './useRightPan';
import { useShortcuts } from './useShortcuts';
import { useTransformer } from './useTransformer';
import { useVideoControls } from './useVideoControls';
import { useSpellcheck } from '@/composables/useSpellcheck';
import CadInspector from '@/features/cad/CadInspector.vue';
import type { CadSettings } from '@/features/cad/context';
import { LASER, UNITS_PER_MM, provideCad } from '@/features/cad/context';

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
    },
);

// A CAD board: everything drawn on it hears so (features/cad/context)
provideCad(computed(() => props.cad));

const emit = defineEmits<{ change: [Item[]]; deck: [Deck | null] }>();

const board = useBoard(props.items);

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

// The app's pages grow with their content, which would let the board run off
// the bottom of the window: the canvas is then partly unreachable, and the
// whole page scrolls instead of panning. Hold it to the space actually on
// screen. The offset is taken from the document, not the viewport -- read
// while the page happens to be scrolled, a viewport-relative top is negative
// and makes the board taller still.
const page = useTemplateRef<HTMLElement>('page');
const pageOffset = ref(0);

const measurePage = () => {
    const element = page.value;

    if (element) {
        pageOffset.value = Math.round(
            element.getBoundingClientRect().top + window.scrollY,
        );
    }
};

onMounted(measurePage);
useEventListener(window, 'resize', measurePage);

// Presenting, the board is the whole screen: laid over the page even where
// the browser won't go full screen (an iPhone)
const pageStyle = computed(() =>
    presenting.value ? {} : { height: `calc(100svh - ${pageOffset.value}px)` },
);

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
// ...and the one breadboard part picked, to see in 3D
const partPicked = computed(() => {
    const [one, ...more] = board.selected.value;
    const symbol = one && !more.length ? symbolOf(one.symbol) : undefined;

    return props.circuit && symbol?.real ? one : null;
});

// Parts drawn as they look keep their true size, their legs a hole's pitch
// apart: turned only by quarters, never stretched off the holes
const realOnly = computed(
    () =>
        board.selected.value.length > 0 &&
        board.selected.value.every((item) => !!symbolOf(item.symbol)?.real),
);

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

// A circuit shows what wiring a breadboard takes, the rest of the board's
// tools put away until whoever is looking wants them (features/circuits)
const lean = computed(() => props.circuit && !boardToolsOn.value);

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

// The slide one selected item is on, for animating it there
const selectedSlide = computed(() => {
    const [one, more] = board.selected.value;

    if (!one || more || one.kind === 'frame') {
        return null;
    }

    const home = groupKeys(board.items.value).get(one.id);

    return board.frames.value.find((frame) => frame.id === home) ?? null;
});

/** What an item is called in a slide's list of animations. */
const nameOf = (id: string) => {
    const item = board.items.value.find((one) => one.id === id);
    const words = item?.text
        ?.split('\n')[0]
        ?.replace(/[*_`#]/g, '')
        .trim();

    return item ? words || item.kind : 'Deleted item';
};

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

// A dot grid that tracks the camera costs nothing as a CSS background, and
// avoids drawing thousands of Konva circles that are never interacted with.
const gridStyle = computed(() => {
    // A CAD board: a line every 10 mm, and a dot every millimetre close up
    if (props.cad) {
        const ten = 10 * UNITS_PER_MM * camera.scale.value;
        const one = ten / 10;
        const line = 'color-mix(in oklab, var(--border) 70%, transparent)';
        const at = `${camera.position.value.x}px ${camera.position.value.y}px`;

        return {
            backgroundImage: [
                `linear-gradient(to right, ${line} 1px, transparent 1px)`,
                `linear-gradient(to bottom, ${line} 1px, transparent 1px)`,
                ...(one >= 6
                    ? [
                          'radial-gradient(circle, var(--border) 1px, transparent 1px)',
                      ]
                    : []),
            ].join(', '),
            backgroundSize: [
                `${ten}px ${ten}px`,
                `${ten}px ${ten}px`,
                ...(one >= 6 ? [`${one}px ${one}px`] : []),
            ].join(', '),
            backgroundPosition: [at, at, ...(one >= 6 ? [at] : [])].join(', '),
            opacity: presenting.value ? 0 : 1,
        };
    }

    const step = 40 * camera.scale.value;

    return {
        backgroundImage:
            'radial-gradient(circle, var(--border) 1px, transparent 1px)',
        backgroundSize: `${step}px ${step}px`,
        backgroundPosition: `${camera.position.value.x}px ${camera.position.value.y}px`,
        opacity: presenting.value ? 0 : 1,
    };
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
    connectorPath: (item) => connectorPath(item),
});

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
    // Wrapped, so the path can be worked out later rather than read now
    connectorPath: (item) => connectorPath(item),
    connectorLabel: (item) => connectorLabel(item),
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
    clearTarget: () => {
        hoveredTarget.value = null;
        hoveredAnchor.value = null;
    },
    startEditing: (id) => startEditing(id),
    connectorPath: (item) => connectorPath(item),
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

// Which pointer that is, where there are several: a pen, the hand resting
// beside it, and the fingers that slide and pinch the board. While the
// vector pen is at work, it has the pointer instead
const { onStagePointerDown, onStagePointerMove } = useGestures({
    stage,
    surface: canvas,
    camera,
    tool,
    panning,
    select: board.select,
    onPointerDown: (event) =>
        pen.active() && !panning.value ? pen.down() : onPointerDown(event),
    onPointerMove: (event) =>
        pen.active() ? pen.move() : onPointerMove(event),
    onPointerUp: () => (pen.active() ? pen.up() : onPointerUp()),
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
// How the slides are kept laid out (the deck's "arranged"); null when not
const keptArranged = computed<Across | null>(() =>
    isAcross(props.deck?.arranged) ? props.deck.arranged : null,
);

const arrangeSlides = (across: Across) => {
    if (board.arrange(across)) {
        fitAll({ animate: true });
    } else {
        toast('The slides are laid out that way already');
    }
};

const keepArranged = (across: Across | null) => {
    const { arranged: _was, ...deck } = props.deck ?? {};

    emit('deck', across ? { ...deck, arranged: across } : deck);

    if (across) {
        arrangeSlides(across);
    }
};

// Kept arranged: laid out again a moment after the board changes -- a slide
// added, taken away, grown -- as part of that change, never mid-drag
const keepLaidOut = useDebounceFn(() => {
    const across = keptArranged.value;

    if (!across || presenting.value) {
        return;
    }

    if (Konva.isDragging()) {
        void keepLaidOut();

        return;
    }

    board.arrange(across, { quietly: true });
}, 500);

watch(
    () => board.revision.value,
    () => keptArranged.value && void keepLaidOut(),
);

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
/** The frame an item's middle is on -- the topmost, where frames overlap. */
const frameUnder = (item: Item): Item | null => {
    const box = boundsOf(item);
    const middle = {
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
        width: 1,
        height: 1,
    };

    return (
        [...board.items.value]
            .reverse()
            .find(
                (one) =>
                    one.kind === 'frame' &&
                    !one.hidden &&
                    one.id !== item.id &&
                    overlaps(boundsOf(one), middle),
            ) ?? null
    );
};

// Picked from the layers, it is brought into view: the list is often the only
// way to find something on a big board. A frame, or a thing on one, shows the
// whole frame, as the slide is seen; anything else is shown at the size its
// words read at. Picked on the canvas, it stays where it is
const pickLayer = ({ id, add }: { id: string; add: boolean }) => {
    if (add) {
        board.toggleInSelection(id);
    } else {
        board.select([id]);
    }

    const item = board.byId.value.get(id);

    if (!item) {
        return;
    }

    const frame = item.kind === 'frame' ? item : frameUnder(item);

    if (frame) {
        camera.focus(boundsOf(frame), {
            animate: true,
            padding: 48,
            inset: uncovered(),
        });
    } else {
        camera.readable(boundsOf(item), { inset: uncovered() });
    }
};

// Slides about to go that have notes beside them: whether those go too
const askingNotes = ref<{ notes: number; slides: string[] } | null>(null);

const removeSelection = (withNotes?: boolean) => {
    const ids = [...board.selection.value];
    const slides = board.selected.value.filter((item) => item.kind === 'frame');
    const notes = slides.flatMap((slide) =>
        notesOf(board.items.value, slide.id).filter(
            (note) => !ids.includes(note.id),
        ),
    );

    if (notes.length && withNotes === undefined) {
        askingNotes.value = {
            notes: notes.length,
            slides: slides
                .filter((slide) =>
                    notes.some((note) => note.slide === slide.id),
                )
                .map(itemName),
        };

        return;
    }

    const cleared = board.remove(
        withNotes ? [...ids, ...notes.map((note) => note.id)] : ids,
    );

    // A screen or a thing taken away takes with it what Play did with it --
    // going there, showing it: say how many lost something
    if (cleared) {
        toast(
            cleared === 1
                ? 'One thing in Play used what was deleted: that part of it is gone'
                : `${cleared} things in Play used what was deleted: those parts are gone`,
        );
    }
};

// Typing a number in the inspector edits the one selected item
const resizeSelection = (change: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
}) => {
    const item = board.selected.value[0];

    if (!item) {
        return;
    }

    board.commit();

    // A frame moved takes along what is on it and its notes (model/slides)
    if (
        item.kind === 'frame' &&
        (change.x !== undefined || change.y !== undefined)
    ) {
        const dx = (change.x ?? item.x) - item.x;
        const dy = (change.y ?? item.y) - item.y;

        for (const other of carriedBy(board.items.value, [item.id])) {
            Object.assign(other, movedBy(other, dx, dy));
        }
    }

    if (change.x !== undefined) item.x = change.x;
    if (change.y !== undefined) item.y = change.y;
    if (change.width !== undefined) item.width = Math.max(12, change.width);
    if (change.height !== undefined) item.height = Math.max(12, change.height);
};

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
            : onClick(event),
});

/** A sketch kept on its Uno, as its notes: undone like any change. */
// A circuit built from a diagram, laid out again from it: one step, undone
// as one
const layOutAgain = () => {
    const again = laidOutAgain(board.items.value);

    if ('error' in again) {
        toast.error(again.error);

        return;
    }

    board.swap(again.remove, again.placed);
    toast.success('Laid out again from its diagram.', {
        action: { label: 'Undo', onClick: () => board.undo() },
    });
};

const keepSketch = (id: string, text: string) => {
    const uno = board.byId.value.get(id);

    if (uno && uno.notes !== text) {
        board.commit();
        uno.notes = text;
    }
};

// A fix the bench worked out, made: each item it changes, as one step to undo
const fixIt = (change: Change) => {
    const found = change.edits.filter((edit) =>
        board.byId.value.has(edit.item),
    );

    if (!found.length) {
        return;
    }

    board.commit();

    for (const edit of found) {
        const item = board.byId.value.get(edit.item)!;
        Object.assign(item, edit.patch);

        // A new part in its place: nothing broken left to keep
        if (item.broken && !item.broken.length) {
            delete item.broken;
        }
    }

    toast.success(`${change.label}: done.`, {
        action: { label: 'Undo', onClick: () => board.undo() },
    });
};

// What the bench pushed past what it survives, broken: kept on each part, so
// it stays so -- after a reload, for everyone on the board -- until replaced
watch([() => bench.value?.breaks, partsBreak], ([breaks]) => {
    if (!partsBreak.value || !breaks?.length) {
        return;
    }

    const fresh = breaks.filter(
        (one) => !board.byId.value.get(one.item)?.broken?.includes(one.what),
    );

    if (!fresh.length) {
        return;
    }

    board.commit();

    for (const one of fresh) {
        const item = board.byId.value.get(one.item);

        if (item) {
            item.broken = [...(item.broken ?? []), one.what];
        }
    }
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
    offered: (wanted) => !lean.value || circuitTool(wanted),
});

// vue-konva components render a fragment, so Vue cannot inherit listeners onto
// them and warns on every mount. Konva's own events bubble, so one set on the
// layer covers every item and stays cheap with hundreds of them.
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

onMounted(() => {
    const layer = contentLayer.value?.getNode();
    const overlay = overlayLayer.value?.getNode();

    overlay?.on('dragstart', (event) => {
        if (event.target.name().startsWith(ENDPOINT)) {
            board.commit();
            // The dots come out while an end is in the air, so there is
            // something to aim at
            draggingEnd.value = true;
        }
    });
    overlay?.on('dragmove', (event) => {
        if (event.target.name().startsWith(ENDPOINT)) {
            onEndpointDragMove(event as Konva.KonvaEventObject<DragEvent>);
        }
    });
    overlay?.on('dragend', () => {
        hoveredTarget.value = null;
        hoveredAnchor.value = null;
        draggingEnd.value = false;
    });

    layer?.on('dragstart', onItemDragStart);
    layer?.on('dragmove', onItemDragMove);
    layer?.on('dragend', onItemDragEnd);

    // Opened on everything there is: as soon as the canvas has a size, and
    // again once the page has finished laying itself out -- its size settles
    // over a few frames, and can even read nothing for one of them -- unless
    // the camera has been moved in between
    let fittedTo = '';
    const cameraNow = () =>
        `${camera.position.value.x},${camera.position.value.y},${camera.scale.value}`;
    const fitAgain = useDebounceFn(() => {
        stopWaiting();

        if (width.value && cameraNow() === fittedTo) {
            fitAll();
        }
    }, 150);
    const stopWaiting = watch(
        [width, height],
        ([across, down]) => {
            if (!across || !down) {
                return;
            }

            if (!fittedTo) {
                fitAll();
                fittedTo = cameraNow();
            }

            void fitAgain();
        },
        { immediate: true },
    );
});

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
    connectorPath: (item) => connectorPath(item),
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

// Which connectors hang off each shape: only connectors coming and going
// change it, so moving shapes about leaves it be
const attached = computed(() => attachmentsOf(board.items.value));
// Every line's route, worked out together: round the items in its way and
// out of the lanes of the others
const routes = computed(() =>
    connectorRoutes(board.items.value, board.byId.value, attached.value),
);
// Where lines cross, which hops over which
const hops = computed(() => connectorHops(board.items.value, connectorPath));
// On a breadboard, run: a wire on a pin in danger -- asked for too much, a
// battery shorted -- glows red along its length, while it lasts
const endsInDanger = computed(() => {
    const ends = new Set<string>();

    for (const [id, reading] of bench.value?.parts ?? []) {
        for (const trouble of reading.trouble ?? []) {
            if (trouble.level === 'danger') {
                ends.add(`${id}:${trouble.pin ?? '*'}`);
            }
        }
    }

    return ends;
});
const inDanger = (item: Item) =>
    isConnector(item) &&
    [item.from, item.to].some(
        (end) =>
            !!end?.item &&
            (endsInDanger.value.has(`${end.item}:${end.pin}`) ||
                endsInDanger.value.has(`${end.item}:*`)),
    );

// In a circuit, the net the pointer is on -- a wire, a leg, a hole -- lit:
// its holes ringed, the other wires faded, so where one goes is plain
const litNet = useNetHover(
    board.items,
    computed(() =>
        props.circuit && !presenting.value && netHoverOn.value
            ? pointerOnBoard.value
            : null,
    ),
    (item) => connectorPath(item),
    camera.scale,
);

// ...drawn so the line that hops is over the one it hops
const painted = computed(() =>
    hopsOnTop(drawn.value, hops.value).map((item) =>
        endsInDanger.value.size && inDanger(item)
            ? { ...item, glow: '#dc2626', glowSize: 18 }
            : litNet.value?.wires.size &&
                isConnector(item) &&
                !litNet.value.wires.has(item.id)
              ? { ...item, opacity: 0.2 }
              : item,
    ),
);

// A line not on the board yet -- one being drawn -- is routed on its own
const connectorPath = (item: Item) =>
    routes.value.get(item.id)?.points ??
    connectorPoints(item, board.byId.value, attached.value);
const connectorLabel = (item: Item) => routes.value.get(item.id)?.label ?? null;

// For what the page puts beside it -- a prototype's screens bar goes to a
// screen and adds one -- the board and its camera
defineExpose({ board, camera });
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
            :prototype="!!props.prototype || !!props.cad || props.circuit"
            :lean="lean"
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
            @drop="onDropFiles"
            @pointerdown.capture="swipe.down"
            @pointerup.capture="swipe.up"
            @pointercancel.capture="swipe.cancel"
            @pointermove="onCanvasPointer"
            @pointerleave="
                pointers?.point(null);
                pointerOnBoard = null;
            "
            :data-camera="`${camera.position.value.x},${camera.position.value.y},${camera.scale.value}`"
            class="relative flex-1 overflow-hidden"
            :style="{ backgroundColor: presenting ? '#000' : theme.paper }"
            :class="{
                'min-h-[420px]': !presenting,
                'cursor-grab': panning,
                'cursor-grabbing': rightPan.dragging.value,
                'board-erasing': tool === 'eraser' && !panning,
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

                    <!-- The notes a slide has, while picked, and the handle
                         that makes one -->
                    <SlideTies
                        v-if="
                            !presenting &&
                            !props.prototype &&
                            !props.cad &&
                            !props.circuit
                        "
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
            <SlideNotesDialog v-model="askingNotes" @delete="removeSelection" />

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
                    @board-tools="boardToolsOn = $event"
                    @circuit-text="writingCircuit = true"
                    @templates="choosingTemplate = true"
                    :my-shapes="props.myShapes ? myShapes.shapes.value : null"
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
                <LayersPanel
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

            <Tip text="Show the layers">
                <button
                    v-show="!presenting && !layersOpen"
                    type="button"
                    class="board-pill board-corner top-3 left-3"
                    aria-label="Show the layers"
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
                    :hide-geometry="!!props.cad"
                    :no-slides="props.circuit"
                    :lean="lean"
                    :selection="board.selected.value"
                    :fill="board.selected.value[0]?.fill ?? fillColour"
                    :stroke="board.selected.value[0]?.stroke ?? strokeColour"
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
                    :grouped="!!board.selectionGroup.value"
                    :savable="!!props.myShapes"
                    @group="board.group"
                    @ungroup="board.ungroup"
                    @save-shape="shapeSaving.start"
                    @duplicate="board.duplicate"
                    @belong="board.belongTo([...board.selection.value], $event)"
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
                @zoom="camera.zoomBy($event, { x: width / 2, y: height / 2 })"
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
                :style="{ opacity: curtain, transitionDuration: `${FADE}ms` }"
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
