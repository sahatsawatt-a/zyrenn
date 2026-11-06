import { describe, expect, it } from 'vitest';
import service from '../../../docker/media/grade.mjs?raw';
import browser from './mediaGrade.mjs?raw';

// The media service can only read docker/media, and the browser can't reach
// it, so the sums are kept twice. The two must stay the same file.
describe('a colour grade kept for the browser and the video service', () => {
    it('is the same file in both places', () => {
        expect(browser).toBe(service);
    });
});
