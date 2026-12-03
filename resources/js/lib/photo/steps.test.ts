import { describe, expect, it } from 'vitest';
import { newShape, newText } from '@/lib/graphic/layers';
import { newHidden, UNEDITED } from './edit';
import { stepName } from './steps';

const SIZE = { width: 1000, height: 800 };

describe('what a step of the history is called', () => {
    it('says what was done to the photo', () => {
        const step = (change: object) =>
            stepName(UNEDITED, { ...UNEDITED, ...change });

        expect(step({ rotate: 90 })).toBe('Turned');
        expect(step({ flipX: true })).toBe('Flipped');
        expect(step({ angle: 2 })).toBe('Straightened');
        expect(step({ crop: { x: 0, y: 0, width: 0.5, height: 1 } })).toBe(
            'Cropped',
        );
        expect(step({ warmth: 20 })).toBe('Warmth');
        expect(step({ warmth: 20, contrast: 120 })).toBe('A look');
        expect(step({ hidden: [newHidden(UNEDITED.crop, 'blur')] })).toBe(
            'Added a hidden area',
        );
        expect(step({ maxSide: 1024 })).toBe('Size to save at');
        expect(stepName({ ...UNEDITED, rotate: 90 }, UNEDITED)).toBe(
            'Back to the original',
        );
    });

    it('a circle, which is cropped square with it, is said to be a circle', () => {
        expect(
            stepName(UNEDITED, {
                ...UNEDITED,
                shape: 'circle',
                crop: { x: 0.1, y: 0, width: 0.8, height: 1 },
            }),
        ).toBe('Cut to a circle');
    });

    it('says what was done to which layer', () => {
        const words = { ...newText(SIZE), name: 'Title' };
        const shape = { ...newShape(SIZE, 'rect'), name: 'Badge' };
        const withLayers = (...items: object[]) => ({
            ...UNEDITED,
            layers: { size: SIZE, items } as never,
        });
        const both = withLayers(words, shape);

        expect(stepName(UNEDITED, withLayers(words))).toBe('Added Title');
        expect(stepName(both, withLayers(words))).toBe('Took away Badge');
        expect(stepName(both, withLayers(shape, words))).toBe(
            'Put the layers in another order',
        );
        expect(stepName(both, withLayers({ ...words, x: 5 }, shape))).toBe(
            'Moved Title',
        );
        // Named after its words, until it is named itself
        expect(
            stepName(
                both,
                withLayers({ ...words, text: 'Sale', name: 'Sale' }, shape),
            ),
        ).toBe('Typed in Sale');
        expect(
            stepName(both, withLayers(words, { ...shape, hidden: true })),
        ).toBe('Hid Badge');
        expect(
            stepName(both, withLayers(words, { ...shape, opacity: 0.5 })),
        ).toBe('Blended Badge');
    });

    it('says the photo’s own mask was put on and taken off', () => {
        const masked = {
            ...UNEDITED,
            layers: { size: SIZE, items: [], photoMask: 'blob:a' },
        };

        expect(stepName(UNEDITED, masked)).toBe('Hid part of the photo');
        expect(stepName(masked, { ...UNEDITED, rotate: 90 as const })).toBe(
            'Showed all of the photo',
        );
    });
});
