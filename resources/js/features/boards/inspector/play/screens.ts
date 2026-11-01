import type { Item } from '../../model/items';
import { nameOf } from '../../model/items';

// A prototype's screens and what is on one, as the Play settings list them
// for an action to go to, show or hide (PlaySettings, ScreenPlaySettings).

/** Every screen, by id and its first line (or its number). */
export const screensOf = (items: Item[]) =>
    items
        .filter((item) => item.kind === 'frame')
        .map((frame, at) => ({
            id: frame.id,
            title: frame.text.trim().split('\n')[0] || `Screen ${at + 1}`,
        }));

/**
 * What is on a screen, by the screen each item is on (groupKeys): neither
 * screens nor lines.
 */
export const thingsOn = (
    items: Item[],
    keys: Map<string, string>,
    screen: string | undefined,
) =>
    items
        .filter(
            (item) =>
                item.kind !== 'frame' &&
                item.kind !== 'arrow' &&
                keys.get(item.id) === screen,
        )
        .map((item) => ({ id: item.id, name: nameOf(item) }));
