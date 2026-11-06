import { ref } from 'vue';
import { xsrfToken } from '@/lib/utils';
import * as materialRoutes from '@/routes/cad/materials';
// What a sheet is, and what follows from it: how thick it usually comes, how
// much the beam takes (the kerf), the colour it is shown in 3D, and whether
// its parts are put together with finger joints -- leather is stitched.
// Figures are a starting point for a usual hobby laser; change them to suit.

export type Material = {
    key: string;
    label: string;
    thickness: number;
    kerf: number;
    colour: string;
    joints: boolean;
    // A person's own: what their laser runs it at, as they tested it
    speed?: number | null;
    passes?: number | null;
};

export const MATERIALS: Material[] = [
    {
        key: 'plywood',
        label: 'Plywood',
        thickness: 3,
        kerf: 0.15,
        colour: '#d8b384',
        joints: true,
    },
    {
        key: 'mdf',
        label: 'MDF',
        thickness: 3,
        kerf: 0.2,
        colour: '#a47e57',
        joints: true,
    },
    {
        key: 'acrylic',
        label: 'Acrylic',
        thickness: 3,
        kerf: 0.15,
        colour: '#a9d6f5',
        joints: true,
    },
    {
        key: 'leather',
        label: 'Leather',
        thickness: 2,
        kerf: 0.1,
        colour: '#8b5a2b',
        joints: false,
    },
    {
        key: 'cardboard',
        label: 'Cardboard',
        thickness: 2,
        kerf: 0.2,
        colour: '#c8a46e',
        joints: true,
    },
];

/**
 * A person's own materials, kept with them on every device
 * (CadMaterialController): loaded once, the first time they are wanted.
 */
export const ownMaterials = ref<Material[]>([]);
let loaded: Promise<void> | null = null;

const send = async (method: string, body?: unknown) => {
    const response = await fetch(materialRoutes.index.url(), {
        method,
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (!response.ok) {
        throw new Error('Your materials couldn’t be saved.');
    }

    ownMaterials.value = (await response.json()).materials;
};

export const loadOwnMaterials = () => (loaded ??= send('GET').catch(() => {}));

/** One kept, under a name of its own; one of the same name is replaced. */
export const keepMaterial = (material: Omit<Material, 'key'>) => {
    const named = material.label.trim().toLowerCase();
    const others = ownMaterials.value.filter(
        (one) => one.label.toLowerCase() !== named,
    );
    const key = `mine-${named.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'material'}`;

    return send('PUT', {
        materials: [...others, { ...material, key }].slice(-40),
    });
};

export const forgetMaterial = (key: string) =>
    send('PUT', {
        materials: ownMaterials.value.filter((one) => one.key !== key),
    });

/** The material a sheet is called, by its name, one's own first; plywood when it is none of them. */
export const materialOf = (name: string): Material =>
    [...ownMaterials.value, ...MATERIALS].find(
        (material) =>
            name.trim().toLowerCase() === material.key ||
            name.trim().toLowerCase() === material.label.toLowerCase(),
    ) ?? MATERIALS[0];
