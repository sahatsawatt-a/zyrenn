import { describe, expect, it } from 'vitest';
import {
    clock,
    fromClock,
    parseYouTube,
    youTubeBlock,
    youTubeEmbed,
    youTubeUrl,
} from './youtube';

const ID = 'dQw4w9WgXcQ';

// The same links as tests/Feature/NoteYouTubeTest.php, read the same way
describe('parseYouTube', () => {
    it.each([
        [`https://www.youtube.com/watch?v=${ID}`, null],
        [`https://youtube.com/watch?v=${ID}&list=PL123&index=2`, null],
        [`http://m.youtube.com/watch?feature=share&v=${ID}`, null],
        [`https://youtu.be/${ID}`, null],
        [`https://youtu.be/${ID}?si=abc&t=42`, 42],
        [`https://www.youtube.com/shorts/${ID}`, null],
        [`https://www.youtube.com/embed/${ID}?start=75`, 75],
        [`https://www.youtube-nocookie.com/embed/${ID}`, null],
        [`https://www.youtube.com/live/${ID}`, null],
        [`https://www.youtube.com/watch?v=${ID}&t=1m30s`, 90],
        [`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`, 3723],
        [`https://www.youtube.com/watch?v=${ID}&t=90s`, 90],
        [`https://www.youtube.com/watch?v=${ID}#t=15`, 15],
        [`https://www.youtube.com/watch?v=${ID}&t=0`, null],
        // As an address bar shows it, without https://
        [`youtube.com/watch?v=${ID}`, null],
        [`www.youtube.com/watch?v=${ID}&t=42`, 42],
        [`youtu.be/${ID}`, null],
    ])('reads %s', (url, start) => {
        expect(parseYouTube(url)).toEqual({ video: ID, start });
    });

    it.each([
        'https://www.youtube.com/',
        'https://www.youtube.com/@channel',
        'https://www.youtube.com/watch?v=short',
        'https://www.youtube.com/playlist?list=PL123',
        `https://notyoutube.com/watch?v=${ID}`,
        `https://youtu.be.example.com/${ID}`,
        `javascript://youtu.be/${ID}`,
        `https://youtu.be/${ID} and more`,
        `notyoutube.com/watch?v=${ID}`,
    ])('leaves %s alone', (url) => {
        expect(parseYouTube(url)).toBeNull();
    });
});

describe('the addresses of a video', () => {
    it('is written as the watch link, with where it starts', () => {
        expect(youTubeUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`);
        expect(youTubeUrl(ID, 90)).toBe(
            `https://www.youtube.com/watch?v=${ID}&t=90s`,
        );
    });

    it('plays from youtube-nocookie.com', () => {
        expect(youTubeEmbed(ID, 90)).toBe(
            `https://www.youtube-nocookie.com/embed/${ID}?rel=0&playsinline=1&start=90`,
        );
        expect(youTubeEmbed(ID)).not.toContain('start=');
    });

    it('is a block with its caption', () => {
        expect(youTubeBlock(`https://youtu.be/${ID}`, ' Gears ')).toEqual({
            type: 'youtube',
            attrs: { video: ID, start: null, caption: 'Gears' },
        });
        expect(youTubeBlock('https://example.com')).toBeNull();
    });
});

describe('a start, as typed and as shown', () => {
    it('reads a clock or seconds', () => {
        expect(fromClock('1:30')).toBe(90);
        expect(fromClock('1:02:03')).toBe(3723);
        expect(fromClock('90')).toBe(90);
        expect(fromClock('2m5s')).toBe(125);
        expect(fromClock('0:00')).toBeNull();
        expect(fromClock('soon')).toBeNull();
    });

    it('shows it as a clock', () => {
        expect(clock(90)).toBe('1:30');
        expect(clock(3723)).toBe('1:02:03');
        expect(clock(null)).toBe('');
    });
});
