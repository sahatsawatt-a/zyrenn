import { readFence, writeFence } from '@/features/notes/lib/links';

// A part from the Parts page shown in a note: a ```part fence of "key:
// value" lines -- which part ("bb_servo", "system:display_5161as") and, if
// it comes in kinds, which ("value: 10k") -- so it reads in Markdown as what
// it is.
export const PART_LANGUAGE = 'part';

export interface PartBlockPart {
    part: string;
    value: string;
}

export const readPartFence = (source: string): PartBlockPart | null => {
    const values = readFence(source);
    const part = values.part?.trim() ?? '';

    return /^(system:)?[a-z0-9_]{2,60}$/.test(part)
        ? { part, value: values.value?.trim() ?? '' }
        : null;
};

export const writePartFence = (part: Partial<PartBlockPart>) =>
    writeFence({ part: part.part ?? '', value: part.value || null });
