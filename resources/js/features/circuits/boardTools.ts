import { useLocalStorage } from '@vueuse/core';
import { symbolOf } from '@/features/boards/circuit/symbols';
import type { Tool } from '@/features/boards/model/items';

/**
 * Whether a circuit shows the rest of a board's tools -- notes, shapes,
 * pens, styles, templates -- as well as what wiring a breadboard takes: off
 * unless whoever is looking turns them on, which this browser remembers.
 */
export const boardToolsOn = useLocalStorage('circuits.board-tools', false);

/** What a circuit is built with, its board's tools put away: picking, wires and its parts. */
export const circuitTool = (tool: Tool): boolean =>
    tool === 'select' ||
    tool === 'arrow' ||
    (tool.startsWith('symbol:') && !!symbolOf(tool.slice(7))?.real);
