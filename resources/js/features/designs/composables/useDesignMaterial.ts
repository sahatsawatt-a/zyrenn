import { useLocalStorage } from '@vueuse/core';
import { computed } from 'vue';

// What a part is printed or cut in, and how full, for its weight. Kept for this
// person rather than with the design: it's about their printer and their stock.
export const MATERIALS = [
    { id: 'pla', label: 'PLA', density: 1.24 },
    { id: 'petg', label: 'PETG', density: 1.27 },
    { id: 'abs', label: 'ABS', density: 1.04 },
    { id: 'asa', label: 'ASA', density: 1.07 },
    { id: 'tpu', label: 'TPU', density: 1.21 },
    { id: 'nylon', label: 'Nylon', density: 1.14 },
    { id: 'resin', label: 'Resin', density: 1.15 },
    { id: 'aluminium', label: 'Aluminium', density: 2.7 },
    { id: 'steel', label: 'Steel', density: 7.85 },
] as const;

const chosen = useLocalStorage<{ id: string; infill: number; walls?: number }>(
    'zyrenn.design.material',
    { id: 'pla', infill: 100, walls: 0.8 },
);

/** How thick a print's solid outside is, unless set: two 0.4 mm lines. */
export const WALLS = 0.8;

/**
 * A print's grams: its outside solid to the walls' thickness (the surface
 * times it, never more than the whole), the rest filled to the infill.
 * Slicers print walls, a top and a bottom solid whatever the infill is, so
 * scaling the whole volume by the infill reads a light part too light.
 */
export const printWeight = (
    cm3: number,
    cm2: number,
    density: number,
    infill: number,
    wallsMm = WALLS,
) => {
    const shell = Math.min(cm3, cm2 * (wallsMm / 10));

    return density * (shell + (cm3 - shell) * (infill / 100));
};

export function useDesignMaterial() {
    const material = computed(
        () =>
            MATERIALS.find((one) => one.id === chosen.value.id) ?? MATERIALS[0],
    );

    /** Grams for a part of this volume and outside, as printed (see printWeight). */
    const weightIn = (cm3: number, cm2 = 0) =>
        printWeight(
            cm3,
            cm2,
            material.value.density,
            chosen.value.infill,
            chosen.value.walls ?? WALLS,
        );

    return { chosen, material, weightIn };
}
