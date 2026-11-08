import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '@/features/robots/challenges';
import { ROBOT_CHALLENGES } from './exercises';

describe('robot challenges as questions', () => {
    it('name the robots page’s challenges, by key and title', () => {
        expect(
            ROBOT_CHALLENGES.map(({ key, title }) => ({ key, title })),
        ).toEqual(CHALLENGES.map(({ key, title }) => ({ key, title })));
    });
});
