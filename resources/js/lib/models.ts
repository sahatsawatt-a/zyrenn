// 3D model files: which ones the app can show, and how to tell them apart.
// Kept in sync with DriveFile::MODEL_EXTENSIONS. The viewer itself
// (components/model) brings Three.js with it, so it is loaded only when a
// model is shown; this file has nothing heavy in it.

export type ModelFormat = 'stl' | 'glb' | 'gltf' | 'obj' | '3mf' | 'ply';

export const MODEL_EXTENSIONS: ModelFormat[] = [
    'stl',
    'glb',
    'gltf',
    'obj',
    '3mf',
    'ply',
];

/** The format a file name says, by its extension. */
export const modelFormat = (name: string): ModelFormat | null => {
    const extension = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase();

    return MODEL_EXTENSIONS.find((format) => format === extension) ?? null;
};

export const isModelFile = (file: { name: string }) =>
    modelFormat(file.name) !== null;

/**
 * The format the file's first bytes say, for one whose name doesn't: a GLB
 * starts "glTF", a 3MF is a zip, a PLY starts "ply", a glTF is JSON with an
 * "asset", an OBJ has "v x y z" lines; anything else is taken as STL, which
 * has no mark of its own when it is binary.
 */
export const sniffModelFormat = (bytes: ArrayBuffer): ModelFormat => {
    const head = new TextDecoder().decode(bytes.slice(0, 1024));

    if (head.startsWith('glTF')) {
        return 'glb';
    }

    if (head.startsWith('PK')) {
        return '3mf';
    }

    if (/^ply\s/.test(head)) {
        return 'ply';
    }

    if (/^\s*\{/.test(head) && head.includes('"asset"')) {
        return 'gltf';
    }

    if (!/^\s*solid\b/.test(head) && /^v\s+-?[\d.]/m.test(head)) {
        return 'obj';
    }

    return 'stl';
};

/** Whether the format has colours of its own, so no colour is put on it. */
export const keepsItsColours = (format: ModelFormat) =>
    format === 'glb' || format === 'gltf' || format === '3mf';

/** The colour a model without its own is drawn in. */
export const MODEL_COLOR = '#9ca3af';
