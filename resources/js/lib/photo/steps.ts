import type { Layer, Layers } from '@/lib/graphic/layers';
import { isUnedited } from './edit';
import type { LightKey, PhotoEdit } from './edit';

// What a step of the photo editor's history is called, told by how the edit
// differs from the one before: nothing has to be said as it is done.

const LIGHT: Record<LightKey, string> = {
    brightness: 'Brightness',
    contrast: 'Contrast',
    saturation: 'Saturation',
    warmth: 'Warmth',
    vignette: 'Vignette',
};

const SHAPES = {
    rect: 'Cut to a rectangle',
    rounded: 'Rounded the corners',
    circle: 'Cut to a circle',
};

const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);

/** What was done to one layer. */
const layerStep = (before: Layer, after: Layer): string => {
    const name = after.name || 'a layer';
    const differ = (...keys: string[]) =>
        keys.some(
            (key) =>
                !same(
                    (before as unknown as Record<string, unknown>)[key],
                    (after as unknown as Record<string, unknown>)[key],
                ),
        );

    if (differ('hidden')) {
        return `${after.hidden ? 'Hid' : 'Showed'} ${name}`;
    }

    if (differ('locked')) {
        return `${after.locked ? 'Locked' : 'Unlocked'} ${name}`;
    }

    // Before its name, which follows what is typed
    if (differ('text')) {
        return `Typed in ${name}`;
    }

    if (differ('name')) {
        return `Renamed it ${name}`;
    }

    if (differ('src')) {
        return `Painted on ${name}`;
    }

    if (differ('mask')) {
        return after.mask ? `Hid part of ${name}` : `Showed all of ${name}`;
    }

    if (differ('filters')) {
        return `Filters on ${name}`;
    }

    if (differ('opacity', 'blend')) {
        return `Blended ${name}`;
    }

    if (differ('x', 'y', 'angle', 'scaleX', 'scaleY', 'flipX', 'flipY')) {
        return `Moved ${name}`;
    }

    return `Changed ${name}`;
};

const layersStep = (
    before: Layers | undefined,
    after: Layers | undefined,
): string | null => {
    const was = before?.items ?? [];
    const now = after?.items ?? [];
    const added = now.filter((each) => !was.some(({ id }) => id === each.id));
    const gone = was.filter((each) => !now.some(({ id }) => id === each.id));

    if (added.length) {
        return `Added ${added.length === 1 ? added[0].name || 'a layer' : `${added.length} layers`}`;
    }

    if (gone.length) {
        return `Took away ${gone.length === 1 ? gone[0].name || 'a layer' : `${gone.length} layers`}`;
    }

    const changed = now.filter(
        (each) =>
            !same(
                each,
                was.find(({ id }) => id === each.id),
            ),
    );

    if (changed.length) {
        return changed.length === 1
            ? layerStep(
                  was.find(({ id }) => id === changed[0].id)!,
                  changed[0],
              )
            : 'Changed the layers';
    }

    if (
        !same(
            was.map(({ id }) => id),
            now.map(({ id }) => id),
        )
    ) {
        return 'Put the layers in another order';
    }

    if (before?.photoMask !== after?.photoMask) {
        return after?.photoMask
            ? 'Hid part of the photo'
            : 'Showed all of the photo';
    }

    return same(before?.photoFilters, after?.photoFilters)
        ? null
        : 'Filters on the photo';
};

const counted = (before: number, after: number, what: string) =>
    after > before
        ? `Added ${what}`
        : after < before
          ? `Took away ${what}`
          : `Changed ${what}`;

/** What was done between two edits, in a few words. */
export const stepName = (before: PhotoEdit, after: PhotoEdit): string => {
    if (isUnedited(after) && !isUnedited(before)) {
        return 'Back to the original';
    }

    const layers = layersStep(before.layers, after.layers);

    if (layers) {
        return layers;
    }

    if (before.rotate !== after.rotate) {
        return 'Turned';
    }

    if (before.flipX !== after.flipX || before.flipY !== after.flipY) {
        return 'Flipped';
    }

    if (before.angle !== after.angle) {
        return 'Straightened';
    }

    if (before.shape !== after.shape) {
        return SHAPES[after.shape];
    }

    if (!same(before.crop, after.crop)) {
        return 'Cropped';
    }

    if (!same(before.hidden, after.hidden)) {
        return counted(
            before.hidden.length,
            after.hidden.length,
            'a hidden area',
        );
    }

    if (
        !same(
            [before.marks, before.markSize, before.markKey, before.keyPlace],
            [after.marks, after.markSize, after.markKey, after.keyPlace],
        )
    ) {
        return counted(before.marks.length, after.marks.length, 'a mark');
    }

    const light = (Object.keys(LIGHT) as LightKey[]).filter(
        (key) => before[key] !== after[key],
    );

    if (light.length) {
        return light.length === 1 ? LIGHT[light[0]] : 'A look';
    }

    if (!same(before.expert, after.expert)) {
        return 'Expert settings';
    }

    return before.maxSide === after.maxSide ? 'Changed' : 'Size to save at';
};
