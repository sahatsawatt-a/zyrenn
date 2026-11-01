import { computed } from 'vue';
import { SHAPE_ARGS } from '../lang/parse';
import type { Axis, PartLine } from '../lang/parse';
import type { DesignPlan } from './useDesign';

// A part of a design as its line of the text, and each change the part's
// panel makes to it: a size, an option, where it is and its turn, its
// copies, its mirror, a prism's corners or a tube's points. Every change is
// written into the line (useDesign.edit), so the text stays what the design is.

export const AXES: Axis[] = ['x', 'y', 'z'];

export function usePartLine(plan: DesignPlan, name: () => string) {
    const part = computed(
        () =>
            plan.read.value.parts.find((each) => each.name === name()) ?? null,
    );

    /** The part's line changed by `change`. */
    const set = (change: (part: PartLine) => void) =>
        plan.edit(name(), (line) => {
            change(line);

            return line;
        });

    const setArg = (at: number, value: string) =>
        set((line) => {
            const wanted = SHAPE_ARGS[line.shape].length;
            line.args = Array.from(
                { length: wanted },
                (_, i) => line.args[i] ?? '0',
            );
            line.args[at] = value || '0';
        });

    const setOption = (word: string, value: string) =>
        set((line) => {
            if (value === '') {
                delete line.options[word];
            } else {
                line.options[word] = value;
            }
        });

    // ---- where it is, and its turn ----

    const setTriple = (which: 'at' | 'turn', axis: number, value: string) =>
        set((line) => {
            const three = [...(line[which] ?? ['0', '0', '0'])] as [
                string,
                string,
                string,
            ];
            three[axis] = value || '0';
            // All nought says nothing: the line leaves it out
            line[which] = three.every((each) => each === '0') ? null : three;
        });

    // ---- its copies ----

    const setRepeat = (
        at: number,
        key: 'count' | 'every' | 'along',
        value: string,
    ) =>
        set((line) => {
            const row = line.repeat[at];

            if (row) {
                (row as Record<string, string>)[key] = value || '1';
            }
        });

    const addRepeat = () =>
        set((line) => {
            const used = new Set(line.repeat.map((row) => row.along));
            const along = AXES.find((axis) => !used.has(axis)) ?? 'x';
            line.repeat.push({ count: '2', every: '10', along });
        });

    const removeRepeat = (at: number) =>
        set((line) => {
            line.repeat.splice(at, 1);
        });

    const toggleMirror = (axis: Axis) =>
        set((line) => {
            line.mirror = line.mirror.includes(axis)
                ? line.mirror.filter((each) => each !== axis)
                : AXES.filter(
                      (each) => each === axis || line.mirror.includes(each),
                  );
        });

    // ---- a prism's corners, a tube's points ----

    // A tube's points are x, y, z and two make one; a prism's and a revolve's
    // are two numbers each, and three make one
    const inTube = computed(() => part.value?.shape === 'tube');
    const fewestPoints = computed(() => (inTube.value ? 2 : 3));

    const setCorner = (at: number, xy: number, value: string) =>
        set((line) => {
            line.points[at][xy] = value || '0';
        });

    // One more past the last: a tube's on the way it was going, as far again;
    // otherwise, or where they are formulas, 5 further up its last number
    const addCorner = () =>
        set((line) => {
            const last = [...(line.points.at(-1) ?? ['0', '0', '0'])];
            const before = line.points.at(-2);
            const numbers = [...last, ...(before ?? [])].every((each) =>
                Number.isFinite(Number(each)),
            );

            if (inTube.value && before && numbers) {
                line.points.push(
                    last.map((each, i) =>
                        String(
                            Math.round(
                                (2 * Number(each) - Number(before[i])) * 1000,
                            ) / 1000,
                        ),
                    ),
                );

                return;
            }

            const further = last.length - 1;
            const was = last[further];
            last[further] = Number.isFinite(Number(was))
                ? String(Number(was) + 5)
                : `${was} + 5`;
            line.points.push(last);
        });

    const removeCorner = (at: number) =>
        set((line) => {
            if (line.points.length > fewestPoints.value) {
                line.points.splice(at, 1);
            }
        });

    return {
        part,
        set,
        setArg,
        setOption,
        setTriple,
        setRepeat,
        addRepeat,
        removeRepeat,
        toggleMirror,
        inTube,
        fewestPoints,
        setCorner,
        addCorner,
        removeCorner,
    };
}
