import { shallowRef } from 'vue';

type Katex = typeof import('katex').default;

/**
 * KaTeX, which draws formulas: 250 KB that most pages never need, so fetched,
 * with its stylesheet, the first time there is one to draw. Null until then;
 * what reads it as it draws is drawn again once it has come.
 */
export const katex = shallowRef<Katex | null>(null);

let coming: Promise<Katex> | null = null;

export const loadKatex = (): Promise<Katex> => {
    coming ??= Promise.all([
        import('katex'),
        import('katex/dist/katex.min.css'),
    ]).then(
        ([module]) => (katex.value = module.default),
        (problem) => {
            // Cut off: the next formula asks again
            coming = null;

            throw problem;
        },
    );

    return coming;
};
