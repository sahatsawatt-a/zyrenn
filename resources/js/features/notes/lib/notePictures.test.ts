import { describe, expect, it } from 'vitest';
import { knowPictures, pageSource, pictureSize } from './notePictures';

describe('pageSource', () => {
    it('asks for the small copy of a Drive picture', () => {
        expect(pageSource('/drive/files/abc123')).toBe(
            '/drive/files/abc123?as=page',
        );
        // One edited in place, and one read through a note's public link
        expect(pageSource('/drive/files/abc123?v=k2')).toBe(
            '/drive/files/abc123?v=k2&as=page',
        );
        expect(pageSource('/shared/notes/secret/files/abc123')).toBe(
            '/shared/notes/secret/files/abc123?as=page',
        );
    });

    it('leaves every other address as it is', () => {
        for (const src of [
            'https://example.com/drive.jpg',
            '/drive/files/abc123/original',
            '/drive/files/abc123#x',
            'data:image/png;base64,AAAA',
            '',
        ]) {
            expect(pageSource(src)).toBe(src);
        }
    });
});

describe('pictureSize', () => {
    it('knows those the server told of, wherever they are shown from', () => {
        expect(pictureSize('/drive/files/told1')).toBeNull();

        knowPictures({ told1: [1200, 800] });
        knowPictures(null);

        expect(pictureSize('/drive/files/told1?v=2')).toEqual([1200, 800]);
        expect(pictureSize('/shared/notes/s/files/told1')).toEqual([1200, 800]);
        expect(pictureSize('https://example.com/told1')).toBeNull();
    });
});
