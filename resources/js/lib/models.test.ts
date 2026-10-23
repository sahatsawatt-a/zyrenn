import { describe, expect, it } from 'vitest';
import { isModelFile, modelFormat, sniffModelFormat } from './models';

const bytes = (text: string) => new TextEncoder().encode(text).buffer;

describe('modelFormat', () => {
    it.each([
        ['case.stl', 'stl'],
        ['Case.STL', 'stl'],
        ['board.glb', 'glb'],
        ['scene.gltf', 'gltf'],
        ['knob.obj', 'obj'],
        ['lid v2.3mf', '3mf'],
        ['scan.ply', 'ply'],
        ['photo.png', null],
        ['stl', null],
        ['', null],
    ])('%s is %s', (name, format) => {
        expect(modelFormat(name)).toBe(format);
    });

    it('takes a file by its name, as the Drive does', () => {
        expect(isModelFile({ name: 'mount.stl' })).toBe(true);
        expect(isModelFile({ name: 'mount.step' })).toBe(false);
    });
});

describe('sniffModelFormat', () => {
    it.each([
        ['glTF\u0002\u0000\u0000\u0000', 'glb'],
        ['PK\u0003\u0004', '3mf'],
        ['ply\nformat ascii 1.0\n', 'ply'],
        ['{ "asset": { "version": "2.0" } }', 'gltf'],
        ['# made by hand\nv 0 0 0\nv 1 0 0\n', 'obj'],
        ['solid case\nfacet normal 0 0 1\n', 'stl'],
        ['\u0000\u0000binary header', 'stl'],
    ])('%j reads as %s', (head, format) => {
        expect(sniffModelFormat(bytes(head))).toBe(format);
    });
});
