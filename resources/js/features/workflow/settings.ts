import type { Setting } from '@/features/workflow/types';

// What a step's settings may say beyond themselves: when one is shown, and
// the values that stand for a chat's own link rather than a chosen one.

// What a step sends through, from a linked chat: that chat's own
export const LINKED = '*linked';

// Whether a step's settings are as another setting wants them: one value,
// any of a list, or (true) set to anything but none
export function holds(
    when: Setting['when'],
    config: Record<string, unknown>,
): boolean {
    return Object.entries(when ?? {}).every(([other, wanted]) => {
        const now = config[other];

        if (Array.isArray(wanted)) {
            // A setting another is shown by holds one word or none
            return wanted.includes(String((now as string | null) ?? ''));
        }

        return wanted === true
            ? now !== null &&
                  now !== undefined &&
                  now !== '' &&
                  now !== 'none' &&
                  !(Array.isArray(now) && now.length === 0)
            : now === wanted;
    });
}
