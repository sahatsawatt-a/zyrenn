import { readFence, writeFence } from '@/features/notes/lib/links';

// A 3D model shown in a note: a ```model fence of "key: value" lines -- the
// Drive file, its name (which says its format) and the colour it is drawn in
// when it has none of its own -- so it reads in Markdown as what it is. Or
// one of the space's designs, by ref, built as it is now.
export const MODEL_LANGUAGE = 'model';

export interface ModelBlockFile {
    /** Where it is served from, a Drive address: /drive/files/{ref}; "" for a design. */
    file: string;
    /** A design's ref_id; "" for a file. */
    design: string;
    name: string;
    /** "#rrggbb", or "" for the viewer's own grey. */
    color: string;
}

const HEX = /^#[0-9a-f]{6}$/i;

export const readModelFence = (source: string): ModelBlockFile | null => {
    const values = readFence(source);
    const file = values.file?.trim() ?? '';
    const design = values.design?.trim() ?? '';

    // Only an address in this app: the viewer fetches it signed in
    if (
        !/^\/drive\/files\/[A-Za-z0-9]+$/.test(file) &&
        !/^[A-Za-z0-9]{6,16}$/.test(design)
    ) {
        return null;
    }

    return {
        file: design ? '' : file,
        design,
        name: values.name ?? '',
        color: HEX.test(values.color ?? '') ? values.color.toLowerCase() : '',
    };
};

export const writeModelFence = (model: Partial<ModelBlockFile>) =>
    writeFence({
        file: model.design ? '' : (model.file ?? ''),
        design: model.design ?? '',
        name: model.name ?? '',
        color: model.color ?? '',
    });

/** A block showing one of the space's designs, built as it is now. */
export const designBlock = (design: string, name: string) => ({
    type: 'codeBlock',
    attrs: { language: MODEL_LANGUAGE },
    content: [{ type: 'text', text: writeModelFence({ design, name }) }],
});

/** A block showing a model, as the editor inserts it. */
export const modelBlock = (file: string, name: string) => ({
    type: 'codeBlock',
    attrs: { language: MODEL_LANGUAGE },
    content: [{ type: 'text', text: writeModelFence({ file, name }) }],
});
