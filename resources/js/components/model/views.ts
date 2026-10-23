// The sides a 3D thing is looked at from, by name: on the stage (Y up, its
// front towards +Z, as a design stands and a model is shown) each is where
// the camera stands, looking at the middle. Front, back, the sides, top and
// bottom are straight on; "3d" is the stage's own first view, from the
// front, a little above and to the right.

export type ViewName =
    | 'front'
    | 'back'
    | 'left'
    | 'right'
    | 'top'
    | 'bottom'
    | '3d';

export const VIEW_LABELS: Record<ViewName, string> = {
    front: 'Front',
    back: 'Back',
    left: 'Left',
    right: 'Right',
    top: 'Top',
    bottom: 'Bottom',
    '3d': '3D',
};

/** Where the camera stands, as a direction from the middle. */
export const VIEW_FROM: Record<ViewName, [number, number, number]> = {
    front: [0, 0, 1],
    back: [0, 0, -1],
    left: [-1, 0, 0],
    right: [1, 0, 0],
    // A hair off straight up or down, so turning by hand still knows which way is up
    top: [0, 1, 1e-4],
    bottom: [0, -1, 1e-4],
    '3d': [0.8, 0.6, 1.2],
};

/** Sets of views to see at once. */
export const VIEW_SETS = {
    four: ['front', 'right', 'top', '3d'],
    six: ['front', 'back', 'left', 'right', 'top', 'bottom', '3d'],
} satisfies Record<string, ViewName[]>;

export type ViewSet = keyof typeof VIEW_SETS;
