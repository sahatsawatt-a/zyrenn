import { describe, expect, it } from 'vitest';
import { toLetGo } from './keptDocuments';

const limits = { most: 3, bytes: 100, longest: 1000 };
const copy = (key: string, at: number, size = 10, user = 1) => ({
    key,
    user,
    size,
    at,
});

describe('toLetGo', () => {
    it('keeps those opened last, up to how many and how much', () => {
        expect(
            toLetGo(
                [copy('a', 1), copy('b', 4), copy('c', 2), copy('d', 3)],
                1,
                5,
                limits,
            ),
        ).toEqual(['a']);
        expect(
            toLetGo(
                [copy('a', 1, 60), copy('b', 2, 60), copy('c', 3, 20)],
                1,
                5,
                limits,
            ),
        ).toEqual(['a']);
    });

    it('lets go of another person’s, and of old ones', () => {
        expect(
            toLetGo(
                [
                    copy('theirs', 1900, 10, 2),
                    copy('old', 500),
                    copy('a', 1500),
                ],
                1,
                2000,
                limits,
            ),
        ).toEqual(['theirs', 'old']);
    });
});
