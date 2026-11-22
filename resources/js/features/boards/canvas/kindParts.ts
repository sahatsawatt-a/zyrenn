import { defineAsyncComponent, ref } from 'vue';
import type { Ref } from 'vue';

// What only some kinds of board use -- a floor plan's tools and panels, a
// circuit's breadboard, a CAD sheet's panel, a prototype's bars -- fetched
// with a board of that kind rather than with every board. A plain board
// never loads a floor plan's 3D or a robot's physics.
//
// A board of one of these kinds waits for its own parts before it is drawn
// (useKindParts), so it opens whole rather than with panels arriving after:
// each component is made from the same loader the wait awaits, and a module
// once loaded is kept, so the component then resolves at once.
// What is opened by hand -- the house in 3D, a dialog -- is fetched then.

const loadPlanTools = () =>
    import('@/features/floorplans/components/PlanTools.vue');
const loadPlanSide = () =>
    import('@/features/floorplans/components/PlanSide.vue');
const loadPlanInspector = () =>
    import('@/features/floorplans/components/PlanInspector.vue');
const loadPlanSettingsPanel = () =>
    import('@/features/floorplans/components/PlanSettingsPanel.vue');
const loadPlanBar = () =>
    import('@/features/floorplans/components/PlanBar.vue');
const loadBreadboardPanel = () =>
    import('@/features/circuits/BreadboardPanel.vue');
const loadPartInspector = () => import('@/features/circuits/PartInspector.vue');
const loadCadInspector = () => import('@/features/cad/CadInspector.vue');
const loadCadBar = () => import('@/features/cad/CadBar.vue');
const loadPrototypeBar = () => import('@/features/prototypes/PrototypeBar.vue');
const loadScreenFeedback = () =>
    import('@/features/prototypes/ScreenFeedback.vue');

export const PlanTools = defineAsyncComponent(loadPlanTools);
export const PlanSide = defineAsyncComponent(loadPlanSide);
export const PlanInspector = defineAsyncComponent(loadPlanInspector);
export const PlanSettingsPanel = defineAsyncComponent(loadPlanSettingsPanel);
export const PlanBar = defineAsyncComponent(loadPlanBar);
export const BreadboardPanel = defineAsyncComponent(loadBreadboardPanel);
export const PartInspector = defineAsyncComponent(loadPartInspector);
export const CadInspector = defineAsyncComponent(loadCadInspector);
export const CadBar = defineAsyncComponent(loadCadBar);
export const PrototypeBar = defineAsyncComponent(loadPrototypeBar);
export const ScreenFeedback = defineAsyncComponent(loadScreenFeedback);

// Opened by hand: a floor plan's house in 3D (three.js), a circuit written as
// text (the code editor)
export const HousePane = defineAsyncComponent(
    () => import('@/features/houses/HousePane.vue'),
);
export const CircuitTextDialog = defineAsyncComponent(
    () => import('../circuit/CircuitTextDialog.vue'),
);

/** Which kind a board is, as the page is given it. */
export type BoardKindProps = {
    plan?: unknown;
    circuit?: boolean;
    cad?: unknown;
    prototype?: unknown;
};

type Loader = () => Promise<unknown>;

/** The parts each kind shows as it opens. */
const partsOf = (kind: BoardKindProps): Loader[] => [
    ...(kind.plan
        ? [
              loadPlanTools,
              loadPlanSide,
              loadPlanInspector,
              loadPlanSettingsPanel,
              loadPlanBar,
          ]
        : []),
    ...(kind.circuit ? [loadBreadboardPanel] : []),
    ...(kind.cad ? [loadCadInspector, loadCadBar] : []),
    ...(kind.prototype ? [loadPrototypeBar, loadScreenFeedback] : []),
];

/**
 * ...and what it shows at a click, fetched once it is open: a circuit's part
 * picked, in 3D (three.js) -- there by the time one is picked, without the
 * circuit waiting for it to be drawn.
 */
const soonOf = (kind: BoardKindProps): Loader[] =>
    kind.circuit ? [loadPartInspector] : [];

const fetched = (loaders: Loader[]): Promise<unknown> =>
    Promise.all(loaders.map((load) => load()));

/**
 * Whether a board's own parts have arrived, to draw it then: at once for a
 * plain board. Should one fail to come (the app deployed anew under the
 * page), the board is drawn anyway, without it.
 */
export function useKindParts(kind: BoardKindProps): Ref<boolean> {
    const ready = ref(partsOf(kind).length === 0);

    if (!ready.value) {
        void fetched(partsOf(kind))
            .catch(() => undefined)
            .then(() => {
                ready.value = true;
                void fetched(soonOf(kind)).catch(() => undefined);
            });
    }

    return ready;
}
