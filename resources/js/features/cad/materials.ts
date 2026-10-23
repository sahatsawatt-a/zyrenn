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

/** The material a sheet is called, by its name; plywood when it is none of them. */
export const materialOf = (name: string): Material =>
    MATERIALS.find(
        (material) =>
            name.trim().toLowerCase() === material.key ||
            name.trim().toLowerCase() === material.label.toLowerCase(),
    ) ?? MATERIALS[0];
