import type { JSONContent } from '@tiptap/vue-3';
import { useDebounceFn } from '@vueuse/core';
import { onScopeDispose, ref, shallowRef, watch } from 'vue';
import { drawWords } from './exercises';

export type Words = { key: string; words: string; names?: string[] };

const WAIT = 300;

// Drawn just as it is typed, it would only say the same thing twice
const looksAsTyped = (doc: JSONContent, words: string) => {
    const [only, ...rest] = doc.content ?? [];

    return (
        rest.length === 0 &&
        only?.type === 'paragraph' &&
        (only.content ?? []).every(
            (node) => node.type === 'text' && !node.marks?.length,
        ) &&
        (only.content ?? []).map((node) => node.text).join('') === words.trim()
    );
};

/**
 * Words as their writer types them, drawn by the server as doing the exercise
 * will draw them, a moment after each change and asking only for what is new.
 * "drawn" has those that come out looking different from what is typed, by key,
 * and holds the last it had until the next arrives or if it can't be reached.
 */
export const useDrawnWords = (refId: () => string, wanted: () => Words[]) => {
    const drawn = shallowRef<Record<string, JSONContent>>({});
    const unreachable = ref(false);
    const known = new Map<string, JSONContent | null>();
    let latest = 0;

    const asKnown = ({ words, names }: Words) =>
        JSON.stringify([words, names ?? []]);

    const look = async () => {
        const turn = ++latest;
        const now = wanted().filter(({ words }) => words.trim() !== '');
        const missing = [
            ...new Map(
                now
                    .filter((one) => !known.has(asKnown(one)))
                    .map((one) => [asKnown(one), one]),
            ).values(),
        ];

        if (missing.length > 0) {
            try {
                const { docs } = await drawWords(
                    refId(),
                    missing.map(({ words, names }) => ({ words, names })),
                );

                if (known.size > 500) {
                    known.clear();
                }

                missing.forEach((one, at) =>
                    known.set(asKnown(one), docs[at] ?? null),
                );
            } catch {
                unreachable.value = turn === latest;

                return;
            }
        }

        if (turn !== latest) return;

        unreachable.value = false;

        const next: Record<string, JSONContent> = {};

        for (const one of now) {
            const doc = known.get(asKnown(one));

            if (doc && !looksAsTyped(doc, one.words)) {
                next[one.key] = doc;
            }
        }

        drawn.value = next;
    };

    watch(() => JSON.stringify(wanted()), useDebounceFn(look, WAIT));
    void look();

    // Answers still on their way change nothing
    onScopeDispose(() => (latest = Number.POSITIVE_INFINITY));

    return { drawn, unreachable };
};
