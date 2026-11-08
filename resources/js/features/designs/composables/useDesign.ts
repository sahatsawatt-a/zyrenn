import { computed, ref, shallowRef, watch } from 'vue';
import { sameness, useRevisionedSave } from '@/composables/useRevisionedSave';
import type { Built, Components } from '../engine/build';
import { PLA_DENSITY } from '../engine/build';
import { evaluateDesign } from '../lang/evaluate';
import { KEYWORDS, UNITS, parseDesign } from '../lang/parse';
import { undriven } from '../lang/robotDrives';
import type { BasicShape, PartLine, Problem, SizeLine } from '../lang/parse';
import {
    addPart,
    addSize,
    changePart,
    changeSize,
    countNumber,
    duplicatePart,
    freeName,
    linkNumber,
    movePart,
    removePart,
    removeSize,
    renameSize,
    setSetting,
    setSize,
    sizeUses,
    written,
} from '../lang/edit';
import { renameInJoints } from '../lang/robotEdit';
import type { Shape } from '../lang/evaluate';
import type { HandleChange } from './useHandles';
import { useTextHistory } from './useTextHistory';
import { designSource, saveDesign, StaleDesign } from '../lib/designs';

// A design open on its page: its text read and worked out as it is typed,
// built a moment later (the newest build wins), and saved a moment after
// each change with a picture of it for the list (useRevisionedSave).

export type OpenDesign = {
    ref_id: string;
    title: string;
    source: string;
    revision: number;
    has_preview: boolean;
};

type Copy = {
    title: string;
    source: string;
    revision: number;
    edited_by?: string | null;
};

/** How long typing rests before the shape is built again, in ms. */
const BUILD_AFTER = 120;

/** A list kept in this browser; empty where it can't be. */
const remembered = (key: string): string[] => {
    try {
        const kept = JSON.parse(localStorage.getItem(key) ?? '[]');

        return Array.isArray(kept)
            ? kept.filter((x) => typeof x === 'string')
            : [];
    } catch {
        return [];
    }
};

const remember = (key: string, list: string[]) => {
    try {
        if (list.length) {
            localStorage.setItem(key, JSON.stringify(list));
        } else {
            localStorage.removeItem(key);
        }
    } catch {
        // a private window may refuse; it lasts until the page closes
    }
};

export function useDesign(
    design: OpenDesign,
    editable: boolean,
    /** A picture of the design as it is drawn now, for the list. */
    picture: () => string | null,
    /** The designs it uses whole, as the page was given them. */
    given: Components = {},
) {
    const title = ref(design.title);
    const source = ref(design.source);

    const history = useTextHistory(source);
    const read = computed(() => parseDesign(source.value));
    /** Millimetres to one of the design's units: 1, 10 or 1000. */
    const mmPerUnit = computed(() => UNITS[read.value.settings.units]);
    const worked = computed(() => evaluateDesign(read.value));

    // Parts put out of sight in the builder: left out of the build, so out
    // of the preview and the export too. Only this page's, for this browser;
    // the text keeps them all
    const hiddenKey = `zyrenn:design-hidden:${design.ref_id}`;
    const hidden = ref<string[]>(remembered(hiddenKey));
    watch(hidden, (now) => remember(hiddenKey, now), { deep: true });
    const shown = computed(() =>
        hidden.value.length
            ? worked.value.parts.filter(
                  (part) => !hidden.value.includes(part.name),
              )
            : worked.value.parts,
    );

    // ---- the designs it uses whole ----

    // A component written in (or added) that the page wasn't given is
    // fetched, with those inside it; one that can't be seen is asked for
    // once, and its line says so
    const components = shallowRef<Components>(given);
    const asked = new Set(Object.keys(given));
    const wanted = computed(() =>
        read.value.parts.flatMap((part) =>
            // The system's own parts are on the page already (system/index.ts)
            part.ref && !asked.has(part.ref) && !part.ref.startsWith('system:')
                ? [part.ref]
                : [],
        ),
    );
    watch(
        wanted,
        (refs) => {
            for (const ref of refs) {
                asked.add(ref);
                designSource(ref)
                    .then((found) => {
                        components.value = {
                            ...components.value,
                            ...found.components,
                            [ref]: {
                                title: found.title,
                                source: found.source,
                                revision: found.revision,
                            },
                        };
                    })
                    .catch(() => {
                        // Built without it, its line saying it can't be seen
                    });
            }
        },
        { immediate: true },
    );

    /** A component's title, by its ref; null while it is unknown. */
    const componentTitle = (ref: string | null) =>
        (ref && components.value[ref]?.title) || null;

    // ---- building ----

    const built = shallowRef<Built | null>(null);
    const building = ref(false);
    const buildFailed = ref('');
    let builds = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const build = async () => {
        const mine = ++builds;
        building.value = true;

        try {
            const { buildDesign } = await import('../engine/build');
            const done = await buildDesign(
                shown.value,
                mmPerUnit.value,
                components.value,
            );

            if (mine === builds) {
                built.value = done;
                buildFailed.value = '';
                pictureOnce();
            }
        } catch (error) {
            if (mine === builds) {
                buildFailed.value =
                    (error as Error).message || 'It could not be built.';
            }
        } finally {
            if (mine === builds) {
                building.value = false;
            }
        }
    };

    watch(
        [shown, components],
        () => {
            clearTimeout(timer);
            timer = setTimeout(
                () => void build(),
                built.value ? BUILD_AFTER : 0,
            );
        },
        { immediate: true },
    );

    /** What is wrong, by line: in the text, and in building it. */
    const problems = computed<Problem[]>(() =>
        [...worked.value.problems, ...(built.value?.problems ?? [])].sort(
            (a, b) => a.line - b.line,
        ),
    );

    /** What only moves on the screen: a joint nothing real moves (#166). Warned of, never refused. */
    const warnings = computed<Problem[]>(() => undriven(read.value));

    /** Its size, volume and rough weight, from the last build. */
    const stats = computed(() => {
        const box = built.value?.box;

        if (!box || !built.value) {
            return null;
        }

        const units = read.value.settings.units;
        const cm3 = (built.value.volume * mmPerUnit.value ** 3) / 1000;
        const cm2 = (built.value.area * mmPerUnit.value ** 2) / 100;

        return {
            size: [0, 1, 2].map((i) => box.max[i] - box.min[i]) as [
                number,
                number,
                number,
            ],
            units,
            cm3,
            cm2,
            // A print's weight, for a part; nothing for a room or a house
            grams: units === 'mm' ? cm3 * PLA_DENSITY : null,
            triangles: built.value.triangles,
        };
    });

    // ---- the part the cursor is on ----

    // The part chosen is kept by its name, so a line written above it (a new
    // size) doesn't hand the choice to the part above; the text's cursor
    // going to a line chooses the part there
    const cursorLine = ref(0);
    const chosen = ref<string | null>(null);
    watch(cursorLine, (line) => {
        chosen.value =
            read.value.parts.find((part) => part.line === line)?.name ?? null;
    });
    const selected = computed(() =>
        chosen.value !== null &&
        read.value.parts.some((part) => part.name === chosen.value)
            ? chosen.value
            : null,
    );
    /** Where the part chosen is in the text now, for the cursor to go to. */
    const selectedLine = computed(
        () =>
            read.value.parts.find((part) => part.name === selected.value)
                ?.line ?? 0,
    );

    /** A slider moved: its size's line takes the new value. */
    const slide = (name: string, value: number) => {
        source.value = setSize(source.value, name, value);
    };

    // ---- by hand, on the preview ----

    /** Choose a part, and put the text's cursor on its line. */
    const select = (name: string | null) => {
        const line =
            read.value.parts.find((part) => part.name === name)?.line ?? 0;
        cursorLine.value = line;
        chosen.value = line ? name : null;
    };

    /** A shape's sizes in the order its line writes them. */
    const sizesOf = (shape: Shape): number[] =>
        shape.kind === 'box'
            ? [shape.width, shape.depth, shape.height]
            : shape.kind === 'cylinder'
              ? [shape.diameter, shape.height]
              : shape.kind === 'cone'
                ? [shape.bottom, shape.top, shape.height]
                : shape.kind === 'sphere'
                  ? [shape.diameter]
                  : [];

    /**
     * What a handle came to, written into the part's line. A number that
     * didn't change keeps what was written for it -- a formula stays a
     * formula -- and one that did is written as the number it came to.
     */
    const handle = (change: HandleChange) => {
        const now = worked.value.parts.find(
            (part) => part.name === change.name,
        );

        if (!now) {
            return;
        }

        const keep = (
            texts: string[],
            before: number[],
            after: (number | null)[],
        ) =>
            after.map((value, i) =>
                value === null || Math.abs(value - (before[i] ?? 0)) < 1e-6
                    ? (texts[i] ?? '0')
                    : written(value),
            );

        source.value = changePart(source.value, change.name, (part) => {
            if (change.at) {
                part.at = keep(
                    part.at ?? ['0', '0', '0'],
                    now.at,
                    change.at,
                ) as [string, string, string];
            }

            if (change.turn) {
                const turn = keep(
                    part.turn ?? ['0', '0', '0'],
                    now.turn,
                    change.turn,
                );
                part.turn = turn.every((value) => value === '0')
                    ? null
                    : (turn as [string, string, string]);
            }

            if (change.args) {
                part.args = keep(part.args, sizesOf(now.shape), change.args);
            }

            for (const [word, value] of Object.entries(change.options ?? {})) {
                part.options[word] = written(value);
            }

            return part;
        });
    };

    /** The whole design's colour; null for the viewer's grey. */
    const paint = (colour: string | null) => {
        source.value = setSetting(source.value, 'color', colour);
    };

    /** A part made a hole, or a hole made solid again. */
    const toggleHole = (name: string) => {
        source.value = changePart(source.value, name, (part) => ({
            ...part,
            hole: !part.hole,
        }));
    };

    /** A copy of a part beside it, chosen. */
    const duplicate = (name: string) => {
        const now = worked.value.parts.find((part) => part.name === name);
        const width = built.value?.box
            ? built.value.box.max[0] - built.value.box.min[0]
            : 20;
        const copied = duplicatePart(
            source.value,
            name,
            now ? Math.max(10, Math.round(width / 4)) : 10,
        );
        source.value = copied.source;
        select(copied.name);
    };

    const remove = (name: string) => {
        source.value = removePart(source.value, name);
        select(null);
    };

    /** A new shape, beside what there is, chosen to move into place. */
    const add = (kind: BasicShape) => {
        // A part's size in a part, a room or a house: 20 mm, 10 cm, 1 m
        const s = { mm: 20, cm: 10, m: 1 }[read.value.settings.units];
        const gap = s * 0.75;
        const right = built.value?.box
            ? written(built.value.box.max[0] + gap + s / 2)
            : '0';
        const body = {
            box: `box ${s}, ${s}, ${s}`,
            cylinder: `cylinder ${s}, ${s}`,
            cone: `cone ${s}, 0, ${s}`,
            sphere: `sphere ${s}`,
            text: `text "TEXT" size ${s / 2} depth ${s / 10}`,
            prism: `prism 0, 0; ${s}, 0; 0, ${s} height ${s / 2}`,
            // A spool, from the side: wide, narrow, wide again
            revolve: `revolve 0, 0; ${s / 2}, 0; ${s / 4}, ${s / 2}; ${s / 2}, ${s}; 0, ${s}`,
            // A hook: up, over and down again
            tube: `tube 0, 0, 0; 0, 0, ${s / 2}; ${s / 4}, 0, ${(s * 3) / 4}; ${s / 2}, 0, ${s / 2} thick ${s / 20}`,
            coil: `coil ${s / 2}, ${s}, 5 thick ${s / 20}`,
        }[kind];
        const name = freeName(source.value, kind);
        source.value = addPart(
            source.value,
            `${name}: ${body} at ${right}, 0, 0`,
        );
        select(name);
    };

    /** Another design, used whole, beside what there is, chosen. */
    const addComponent = (ref: string, title: string) => {
        const s = { mm: 20, cm: 10, m: 1 }[read.value.settings.units];
        const right = built.value?.box
            ? written(built.value.box.max[0] + s)
            : '0';
        // Called after its design: "Arduino Uno R3" is arduino_uno_r3
        const base =
            title
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '_')
                .replace(/^[^a-z]+|_+$/g, '')
                .slice(0, 24) || 'component';
        const name = freeName(source.value, base);
        source.value = addPart(
            source.value,
            `${name}: component ${ref} at ${right}, 0, 0`,
        );
        select(name);
    };

    // ---- in the builder: a part's fields, the parts' order, the sizes ----

    /** A part's line changed by the builder, the part still chosen. */
    const edit = (name: string, change: (part: PartLine) => PartLine) => {
        source.value = changePart(source.value, name, change);
    };

    /** A part called something else: still chosen, still hidden if it was. */
    const rename = (name: string, to: string) => {
        source.value = renameInJoints(
            changePart(source.value, name, (part) => ({
                ...part,
                name: to,
            })),
            name,
            to,
        );
        hidden.value = hidden.value.map((each) => (each === name ? to : each));
        select(to);
    };

    /** A part moved up or down the list: it is added or cut in that order. */
    const move = (name: string, by: -1 | 1) => {
        // The part chosen is chosen by its line, which the move changes
        const chosen = selected.value;
        source.value = movePart(source.value, name, by);
        select(chosen);
    };

    const toggleHidden = (name: string) => {
        hidden.value = hidden.value.includes(name)
            ? hidden.value.filter((each) => each !== name)
            : [...hidden.value, name];
    };

    /** Several parts put out of sight together, or all brought back. */
    const setHidden = (names: string[], hide: boolean) => {
        const others = hidden.value.filter((each) => !names.includes(each));
        hidden.value = hide ? [...others, ...names] : others;
    };

    /** A new size, named after the first free "size", "size2"… */
    const newSize = (): string => {
        const taken = new Set(read.value.sizes.map((size) => size.name));
        let name = 'size';

        for (let n = 2; taken.has(name); n++) {
            name = `size${n}`;
        }

        source.value = addSize(
            source.value,
            name,
            String({ mm: 10, cm: 10, m: 1 }[read.value.settings.units]),
        );

        return name;
    };

    const changeSizeLine = (
        name: string,
        change: (size: SizeLine) => SizeLine,
    ) => {
        source.value = changeSize(source.value, name, change);
    };

    const renameSizeTo = (name: string, to: string) => {
        source.value = renameSize(source.value, name, to);
    };

    /** How many lines use a size: one with none can be taken away. */
    const usesOf = (name: string) => sizeUses(source.value, name);

    const removeSizeLine = (name: string) => {
        if (usesOf(name) === 0) {
            source.value = removeSize(source.value, name);
        }
    };

    /**
     * A field's number made a size of its own, named after the field
     * ("Diameter" is diameter), with a slider from nought to twice it.
     * Answers with its name.
     */
    const makeSize = (number: string, label: string): string => {
        const plain = label.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
        const base =
            /^[a-z]/.test(plain) && !KEYWORDS.includes(plain)
                ? plain.replace(/_+$/, '')
                : 'size';
        const taken = new Set(read.value.sizes.map((size) => size.name));
        let name = base;

        for (let n = 2; taken.has(name); n++) {
            name = `${base}${n}`;
        }

        const value = Number(number);
        source.value = changeSize(
            addSize(source.value, name, number),
            name,
            (size) => ({
                ...size,
                from: written(Math.min(0, value * 2)),
                to: written(Math.max(1, value * 2)),
            }),
        );

        return name;
    };

    /** How many of the parts' numbers are written as this one. */
    const sameNumbers = (number: string) => countNumber(source.value, number);

    /** Every part's number written as this one made the size instead. */
    const linkNumbers = (number: string, name: string) => {
        source.value = linkNumber(source.value, number, name);
    };

    // ---- saving ----

    // A design never pictured (new, or made over MCP) gets its picture once it
    // is first drawn; after that, each save brings one
    let pictured = design.has_preview || !editable;
    const pictureOnce = () => {
        if (pictured) {
            return;
        }

        pictured = true;
        // Drawn on the next frame
        requestAnimationFrame(() =>
            requestAnimationFrame(() => {
                const preview = picture();

                if (preview) {
                    void saveDesign(design.ref_id, { preview }).catch(
                        () => (pictured = false),
                    );
                }
            }),
        );
    };

    const saving = useRevisionedSave<Copy, { revision: number }>({
        firstRevision: design.revision,
        editable,
        send: (revision, keepalive) =>
            saveDesign(
                design.ref_id,
                {
                    title: title.value,
                    source: source.value,
                    // Not as the page closes: a picture is too much to send then
                    ...(keepalive ? {} : { preview: picture() }),
                    revision,
                },
                keepalive,
            )
                .then((saved) => ({ saved }))
                .catch((thrown: Error) =>
                    thrown instanceof StaleDesign
                        ? { stale: thrown.current }
                        : { error: thrown.message },
                ),
        apply: (copy) => {
            title.value = copy.title;
            source.value = copy.source;
        },
        held: () => sameness({ title: title.value, source: source.value }),
    });

    watch([title, source], saving.changed);

    return {
        title,
        source,
        read,
        worked,
        built,
        building,
        buildFailed,
        problems,
        warnings,
        stats,
        cursorLine,
        selected,
        selectedLine,
        hidden,
        toggleHidden,
        setHidden,
        edit,
        rename,
        move,
        newSize,
        changeSize: changeSizeLine,
        renameSize: renameSizeTo,
        usesOf,
        removeSize: removeSizeLine,
        makeSize,
        sameNumbers,
        linkNumbers,
        mmPerUnit,
        slide,
        select,
        handle,
        toggleHole,
        paint,
        duplicate,
        remove,
        add,
        addComponent,
        components,
        componentTitle,
        status: saving.status,
        conflict: saving.conflict,
        saveError: saving.saveError,
        takeTheirs: async () => {
            await saving.takeTheirs();
            history.forget();
        },
        keepMine: saving.keepMine,
        canCatchUp: saving.canCatchUp,
        catchUp: (copy: Copy) => {
            // Their copy is in place by the time it returns
            saving.catchUp(copy);
            history.forget();
        },
        undo: history.undo,
        redo: history.redo,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        retry: saving.retry,
        flush: saving.flush,
    };
}

export type DesignPlan = ReturnType<typeof useDesign>;
