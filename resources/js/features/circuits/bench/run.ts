// A circuit worked out as it runs, before resistors' tolerance is asked
// about: on AC cycle by cycle, on DC with what a sketch pulses averaged.
import type { Item } from '@/features/boards/model/items';
import { acIn, pageCycle, settledCycles } from './ac';
import { averagedBench } from './pwm';
import type { Bench, BenchState } from './types';

export const workedOut = (items: Item[], state: BenchState): Bench => {
    // On AC, cycle by cycle: a cycle a frame on the page, else till settled
    if (acIn(items)) {
        return state.step
            ? pageCycle(items, state)
            : settledCycles(items, state);
    }

    return averagedBench(items, state);
};
