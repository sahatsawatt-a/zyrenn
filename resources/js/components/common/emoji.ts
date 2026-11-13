import { useLocalStorage } from '@vueuse/core';
import type { Ref } from 'vue';

// The emoji EmojiGrid offers, and finding one by a word. The list itself
// (emoji.json, written by bin/emoji-list) comes when a picker first opens, not
// with the page.

/** An emoji, its English and Thai names, and the other words it is found by */
export type Emoji = [emoji: string, name: string, thai: string, words: string];
export type EmojiKind = { name: string; tab: string; emoji: Emoji[] };

const MOST_RECENT = 24;

let recent: Ref<string[]> | null = null;

/** The ones chosen lately, the last first -- by any picker, or : in a note */
export const recentEmoji = () =>
    (recent ??= useLocalStorage<string[]>('chat.emoji.recent', []));

/** Notes one as chosen, first among the ones lately */
export function rememberEmoji(emoji: string) {
    const lately = recentEmoji();
    lately.value = [
        emoji,
        ...lately.value.filter((one) => one !== emoji),
    ].slice(0, MOST_RECENT);
}

let loading: Promise<EmojiKind[]> | null = null;

/** Every kind, in order; loaded once for every picker */
export const loadEmoji = () =>
    (loading ??= import('./emoji.json').then(
        (list) => list.default as EmojiKind[],
    ));

/**
 * Those with every word asked for in a name or among their words, the closest
 * first: a name that is just that, then a name that has it, then a word that
 * is it, then any word that has it. Otherwise in the list's own order.
 */
export function findEmoji(
    kinds: EmojiKind[],
    query: string,
    most = 160,
): Emoji[] {
    const whole = query.trim().toLowerCase();

    if (!whole) {
        return [];
    }

    const asked = whole.split(/\s+/);
    const tiers: Emoji[][] = [[], [], [], []];

    for (const kind of kinds) {
        for (const one of kind.emoji) {
            const names = [one[1].toLowerCase(), one[2]];
            const words = one[3].split(' ');

            if (names.includes(whole)) {
                tiers[0].push(one);
            } else if (
                names.some((name) => asked.every((word) => name.includes(word)))
            ) {
                tiers[1].push(one);
            } else if (asked.every((word) => words.includes(word))) {
                tiers[2].push(one);
            } else if (
                asked.every(
                    (word) =>
                        names.some((name) => name.includes(word)) ||
                        one[3].includes(word),
                )
            ) {
                tiers[3].push(one);
            }
        }
    }

    return tiers.flat().slice(0, most);
}
