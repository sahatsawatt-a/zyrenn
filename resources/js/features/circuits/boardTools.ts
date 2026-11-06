import { symbolOf } from '@/features/boards/circuit/symbols';
import type { Tool } from '@/features/boards/model/items';

/** What a circuit is built with, its board's tools put away: picking, wires and its parts. */
export const circuitTool = (tool: Tool): boolean =>
    tool === 'select' ||
    tool === 'arrow' ||
    (tool.startsWith('symbol:') && !!symbolOf(tool.slice(7))?.real);
