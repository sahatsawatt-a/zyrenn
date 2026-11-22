import { describe, expect, it, vi } from 'vitest';
import { watch } from 'vue';

// Each kind's parts stand in for the real ones: what is tested is which are
// fetched, and when the board may be drawn
// (vi.mock is lifted above the file's own lines, so these are too)
const { fetched, part } = vi.hoisted(() => {
    const fetched: string[] = [];
    const part = (name: string) => () => {
        fetched.push(name);

        return { default: { name } };
    };

    return { fetched, part };
});

vi.mock('@/features/floorplans/components/PlanTools.vue', part('PlanTools'));
vi.mock('@/features/floorplans/components/PlanSide.vue', part('PlanSide'));
vi.mock(
    '@/features/floorplans/components/PlanInspector.vue',
    part('PlanInspector'),
);
vi.mock(
    '@/features/floorplans/components/PlanSettingsPanel.vue',
    part('PlanSettingsPanel'),
);
vi.mock('@/features/floorplans/components/PlanBar.vue', part('PlanBar'));
vi.mock('@/features/circuits/BreadboardPanel.vue', part('BreadboardPanel'));
vi.mock('@/features/circuits/PartInspector.vue', part('PartInspector'));
vi.mock('@/features/cad/CadInspector.vue', part('CadInspector'));
vi.mock('@/features/cad/CadBar.vue', part('CadBar'));
vi.mock('@/features/prototypes/PrototypeBar.vue', part('PrototypeBar'));
vi.mock('@/features/prototypes/ScreenFeedback.vue', part('ScreenFeedback'));
vi.mock('@/features/houses/HousePane.vue', part('HousePane'));
vi.mock('../circuit/CircuitTextDialog.vue', part('CircuitTextDialog'));

const { useKindParts } = await import('./kindParts');

/** Every fetch started has come, and what waited on it has run. */
const settled = async () => {
    await vi.dynamicImportSettled();

    for (let turn = 0; turn < 5; turn++) {
        await Promise.resolve();
    }
};

describe('a board kind’s own parts', () => {
    it('draws a plain board at once, fetching nothing', async () => {
        fetched.length = 0;
        const ready = useKindParts({ plan: null, circuit: false, cad: null });

        expect(ready.value).toBe(true);
        await settled();
        expect(fetched).toEqual([]);
    });

    it('draws a floor plan once its tools and panels have come', async () => {
        fetched.length = 0;
        const ready = useKindParts({ plan: {} });

        expect(ready.value).toBe(false);
        await settled();
        expect(ready.value).toBe(true);
        expect(fetched.sort()).toEqual([
            'PlanBar',
            'PlanInspector',
            'PlanSettingsPanel',
            'PlanSide',
            'PlanTools',
        ]);
    });

    it('fetches a circuit’s part in 3D after its breadboard, not before drawing', async () => {
        fetched.length = 0;
        const ready = useKindParts({ circuit: true });
        let atDrawing: string[] = [];
        watch(ready, () => (atDrawing = [...fetched]), { flush: 'sync' });

        expect(ready.value).toBe(false);
        await settled();
        expect(ready.value).toBe(true);
        expect(atDrawing).toEqual(['BreadboardPanel']);
        expect(fetched).toEqual(['BreadboardPanel', 'PartInspector']);
    });
});
