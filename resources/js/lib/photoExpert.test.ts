import { describe, expect, it } from 'vitest';
import {
    adjustPixels,
    channelTables,
    cleanExpert,
    curveThrough,
    fullEdit,
    gradePixels,
    histogramOf,
    isStraightCurve,
    isUnedited,
    levelsThrough,
    linearToSrgb,
    outputSize,
    outputType,
    reduceNoise,
    saveScale,
    sharpenPixels,
    srgbToLinear,
    TONE_KEYS,
    UNEDITED,
    withExpert,
} from './photo';
import type { PhotoEdit, PhotoExpert } from './photo';

// Behaviour measured on real pixel arrays: what each control does to values
// worked out here by hand or from the sRGB standard, not from its own tables.

type Pixels = { data: Uint8ClampedArray; width: number; height: number };

const row = (...colours: number[][]): Pixels => ({
    data: new Uint8ClampedArray(colours.flatMap((c) => [...c, 255])),
    width: colours.length,
    height: 1,
});

const colourAt = ({ data }: Pixels, index: number) =>
    Array.from(data.slice(index * 4, index * 4 + 3));

/** Every grey there is, one pixel a level. */
const greys = () => row(...Array.from({ length: 256 }, (_, v) => [v, v, v]));

/** A picture of random colours, the same each run. */
const speckled = (width: number, height: number, seed = 7): Pixels => {
    let state = seed;
    const next = () => {
        state = (state * 1664525 + 1013904223) >>> 0;

        return state >>> 24;
    };
    const data = new Uint8ClampedArray(width * height * 4);

    for (let i = 0; i < data.length; i += 4) {
        data[i] = next();
        data[i + 1] = next();
        data[i + 2] = next();
        data[i + 3] = 255;
    }

    return { data, width, height };
};

const same = (a: Pixels, b: Pixels) =>
    expect(Array.from(a.data)).toEqual(Array.from(b.data));

const copyOf = (pixels: Pixels): Pixels => ({
    ...pixels,
    data: new Uint8ClampedArray(pixels.data),
});

/** Largest change in any channel between two pictures. */
const mostChange = (a: Pixels, b: Pixels) => {
    let most = 0;

    for (let i = 0; i < a.data.length; i++) {
        most = Math.max(most, Math.abs(a.data[i] - b.data[i]));
    }

    return most;
};

describe('the sRGB transfer function', () => {
    it('matches the standard’s own points and returns from itself', () => {
        // IEC 61966-2-1: the join of the line and the power, and white
        expect(srgbToLinear(0.04045)).toBeCloseTo(0.0031308, 6);
        expect(linearToSrgb(0.0031308)).toBeCloseTo(0.04045, 4);
        expect(srgbToLinear(1)).toBeCloseTo(1, 10);
        // A well-known one: stored 0.5 is about 21.4% of the light
        expect(srgbToLinear(0.5)).toBeCloseTo(0.21404, 4);

        for (let v = 0; v <= 255; v++) {
            expect(linearToSrgb(srgbToLinear(v / 255))).toBeCloseTo(v / 255, 9);
        }
    });
});

describe('exposure', () => {
    it('is a gain in linear light: +1 stop of mid grey lands where sRGB says', () => {
        const done = gradePixels(row([128, 128, 128]), { exposure: 1 });
        const predicted = linearToSrgb(srgbToLinear(128 / 255) * 2) * 255;

        expect(predicted).toBeCloseTo(175.56, 2);
        expect(colourAt(done, 0)).toEqual([176, 176, 176]);
    });

    it('agrees with the true function for every grey and several stops', () => {
        for (const stops of [-3, -1, -0.5, 0.25, 1, 2.5]) {
            const done = gradePixels(greys(), { exposure: stops });

            for (let v = 0; v < 256; v++) {
                const exact =
                    linearToSrgb(
                        Math.min(1, srgbToLinear(v / 255) * 2 ** stops),
                    ) * 255;

                expect(Math.abs(done.data[v * 4] - exact)).toBeLessThanOrEqual(
                    0.51,
                );
            }
        }
    });

    it('comes back from -1 stop then +1 stop nearly where it was', () => {
        const down = gradePixels(greys(), { exposure: -1 });
        const up = gradePixels(down, { exposure: 1 });

        // Only what 8 bits lose in between: down in the dark, half the levels merge
        for (let v = 40; v < 256; v++) {
            expect(Math.abs(up.data[v * 4] - v)).toBeLessThanOrEqual(2);
        }
    });
});

describe('white balance', () => {
    it('warms and cools a grey without changing its luminance', () => {
        const luminance = ([r, g, b]: number[]) =>
            0.2126 * srgbToLinear(r / 255) +
            0.7152 * srgbToLinear(g / 255) +
            0.0722 * srgbToLinear(b / 255);
        const grey = [128, 128, 128];
        const warm = colourAt(gradePixels(row(grey), { temperature: 50 }), 0);
        const cool = colourAt(gradePixels(row(grey), { temperature: -50 }), 0);
        const magenta = colourAt(gradePixels(row(grey), { tint: 60 }), 0);
        const green = colourAt(gradePixels(row(grey), { tint: -60 }), 0);

        expect(warm[0]).toBeGreaterThan(warm[1]);
        expect(warm[1]).toBeGreaterThan(warm[2]);
        expect(cool[2]).toBeGreaterThan(cool[1]);
        expect(cool[1]).toBeGreaterThan(cool[0]);
        expect(magenta[1]).toBeLessThan(magenta[0]);
        expect(green[1]).toBeGreaterThan(green[0]);

        for (const each of [warm, cool, magenta, green]) {
            expect(luminance(each)).toBeCloseTo(luminance(grey), 2);
        }
    });

    it('at 0 leaves every grey neutral and as it was', () => {
        same(gradePixels(greys(), { temperature: 0, tint: 0 }), greys());
    });
});

describe('highlights, shadows, whites and blacks', () => {
    const controls = ['highlights', 'shadows', 'whites', 'blacks'] as const;

    it('never push a neutral off neutral, at any setting', () => {
        for (const key of controls) {
            for (const value of [-100, -37, 22, 100]) {
                const done = gradePixels(greys(), { [key]: value });

                for (let v = 0; v < 256; v++) {
                    const [r, g, b] = colourAt(done, v);
                    expect([key, value, v, g - r, b - r]).toEqual([
                        key,
                        value,
                        v,
                        0,
                        0,
                    ]);
                }
            }
        }

        // Nor all of them at once, with exposure
        const all = gradePixels(greys(), {
            exposure: 0.7,
            highlights: -80,
            shadows: 60,
            whites: 15,
            blacks: -25,
        });

        for (let v = 0; v < 256; v++) {
            const [r, g, b] = colourAt(all, v);
            expect([v, g - r, b - r]).toEqual([v, 0, 0]);
        }
    });

    it('do their work where they should, and leave the other end alone', () => {
        const change = (expert: PhotoExpert, v: number) =>
            gradePixels(greys(), expert).data[v * 4] - v;

        // Highlights: bright greys move, dark ones not at all
        expect(change({ highlights: -100 }, 215)).toBeLessThan(-30);
        expect(change({ highlights: 100 }, 190)).toBeGreaterThan(30);
        expect(change({ highlights: -100 }, 50)).toBe(0);
        // Shadows: dark greys move, bright ones not at all; black stays black
        expect(change({ shadows: 100 }, 50)).toBeGreaterThan(30);
        expect(change({ shadows: -100 }, 50)).toBeLessThan(-20);
        expect(change({ shadows: 100 }, 200)).toBe(0);
        expect(change({ shadows: 100 }, 0)).toBe(0);
        // Whites move the white end, blacks the black end
        expect(change({ whites: -100 }, 255)).toBeLessThan(-40);
        expect(change({ whites: -100 }, 10)).toBeGreaterThanOrEqual(-1);
        expect(change({ blacks: 100 }, 0)).toBeGreaterThan(30);
        expect(change({ blacks: 100 }, 250)).toBeLessThanOrEqual(1);
    });

    it('keep a colour’s hue, multiplying its light by one number', () => {
        const toLight = ([r, g, b]: number[]) => [
            srgbToLinear(r / 255),
            srgbToLinear(g / 255),
            srgbToLinear(b / 255),
        ];
        const start = [200, 120, 60];
        const done = colourAt(
            gradePixels(row(start), { shadows: 40, highlights: -60 }),
            0,
        );
        const [r0, g0, b0] = toLight(start);
        const [r1, g1, b1] = toLight(done);

        expect(done).not.toEqual(start);
        expect(r1 / g1).toBeCloseTo(r0 / g0, 1);
        expect(g1 / b1).toBeCloseTo(g0 / b0, 1);
    });

    it('never turn the picture negative, whatever the mix', () => {
        for (const highlights of [-100, 100]) {
            for (const shadows of [-100, 100]) {
                for (const whites of [-100, 100]) {
                    for (const blacks of [-100, 100]) {
                        const done = gradePixels(greys(), {
                            highlights,
                            shadows,
                            whites,
                            blacks,
                        });

                        for (let v = 1; v < 256; v++) {
                            expect(done.data[v * 4]).toBeGreaterThanOrEqual(
                                done.data[(v - 1) * 4],
                            );
                        }
                    }
                }
            }
        }
    });

    it('bring back detail exposure burnt out', () => {
        const two = () => row([210, 210, 210], [240, 240, 240]);
        const burnt = gradePixels(two(), { exposure: 1 });
        const back = gradePixels(two(), { exposure: 1, highlights: -100 });

        // Both white at +1 stop, and told apart again with highlights down
        expect(colourAt(burnt, 0)[0]).toBe(255);
        expect(colourAt(burnt, 1)[0]).toBe(255);
        expect(colourAt(back, 0)[0]).toBeLessThan(colourAt(back, 1)[0] - 5);
        expect(colourAt(back, 1)[0]).toBeLessThan(255);

        // Two stops take highlights and whites together
        const further = gradePixels(two(), {
            exposure: 2,
            highlights: -100,
            whites: -100,
        });
        expect(colourAt(further, 1)[0]).toBeLessThan(255);
        expect(colourAt(further, 0)[0]).toBeLessThan(colourAt(further, 1)[0]);
    });
});

describe('curves and levels', () => {
    const middle = (y: number) => [
        { x: 0, y: 0 },
        { x: 0.5, y },
        { x: 1, y: 1 },
    ];

    it('a curve through its identity changes nothing', () => {
        const picture = speckled(16, 16);

        same(
            gradePixels(copyOf(picture), {
                curves: { rgb: middle(0.5), r: middle(0.5) },
            }),
            picture,
        );
        expect(isStraightCurve(middle(0.5))).toBe(true);
        expect(isStraightCurve(middle(0.51))).toBe(false);
        expect(channelTables({ curves: { rgb: middle(0.5) } })).toBeNull();
    });

    it('even built as a table, the straight line returns every byte', () => {
        // The curve isn't quite straight in one channel, so tables are built;
        // the channels that are straight must come back byte for byte
        const picture = speckled(32, 32);
        const done = gradePixels(copyOf(picture), {
            curves: { b: middle(0.6) },
        });

        for (let i = 0; i < picture.data.length; i += 4) {
            expect(done.data[i]).toBe(picture.data[i]);
            expect(done.data[i + 1]).toBe(picture.data[i + 1]);
        }
    });

    it('goes through its points, and never overshoots them', () => {
        const points = [
            { x: 0, y: 0 },
            { x: 0.2, y: 0.4 },
            { x: 0.25, y: 0.42 },
            { x: 0.7, y: 0.45 },
            { x: 1, y: 1 },
        ];
        const through = curveThrough(points);

        for (const point of points) {
            expect(through(point.x)).toBeCloseTo(point.y, 6);
        }

        // A natural spline would swing well above 0.45 and back here. Rising
        // points must make a line that only rises
        let last = -1;

        for (let x = 0; x <= 1000; x++) {
            const y = through(x / 1000);
            expect(y).toBeGreaterThanOrEqual(last - 1e-9);
            last = y;
        }

        expect(through(0.5)).toBeGreaterThanOrEqual(0.42);
        expect(through(0.5)).toBeLessThanOrEqual(0.45);
    });

    it('between falling points also stays between them, and runs flat past its ends', () => {
        const through = curveThrough([
            { x: 0.2, y: 0.9 },
            { x: 0.5, y: 0.1 },
            { x: 0.8, y: 0.6 },
        ]);

        for (let x = 200; x <= 500; x++) {
            const y = through(x / 1000);
            expect(y).toBeLessThanOrEqual(0.9 + 1e-9);
            expect(y).toBeGreaterThanOrEqual(0.1 - 1e-9);
        }

        expect(through(0)).toBeCloseTo(0.9, 9);
        expect(through(1)).toBeCloseTo(0.6, 9);
    });

    it('the RGB curve keeps greys neutral; one channel’s curve moves only that one', () => {
        const all = gradePixels(greys(), { curves: { rgb: middle(0.7) } });

        for (let v = 0; v < 256; v++) {
            const [r, g, b] = colourAt(all, v);
            expect([g - r, b - r]).toEqual([0, 0]);
        }

        expect(all.data[128 * 4]).toBeGreaterThan(165);

        const red = gradePixels(row([128, 128, 128]), {
            curves: { r: middle(0.7) },
        });
        expect(colourAt(red, 0).slice(1)).toEqual([128, 128]);
        expect(colourAt(red, 0)[0]).toBeGreaterThan(165);
    });

    it('levels do as their names say', () => {
        const plain = speckled(16, 16);

        same(
            gradePixels(copyOf(plain), {
                levels: {
                    inBlack: 0,
                    gamma: 1,
                    inWhite: 255,
                    outBlack: 0,
                    outWhite: 255,
                },
            }),
            plain,
        );

        // Gamma 2 of a half: the square root
        expect(levelsThrough({ gamma: 2 })(0.5)).toBeCloseTo(Math.SQRT1_2, 6);

        const input = gradePixels(
            row([20, 20, 20], [50, 50, 50], [200, 200, 200], [230, 230, 230]),
            {
                levels: { inBlack: 50, inWhite: 200 },
            },
        );
        expect(colourAt(input, 0)[0]).toBe(0);
        expect(colourAt(input, 1)[0]).toBe(0);
        expect(colourAt(input, 2)[0]).toBe(255);
        expect(colourAt(input, 3)[0]).toBe(255);

        const output = gradePixels(row([0, 0, 0], [255, 255, 255]), {
            levels: { outBlack: 30, outWhite: 220 },
        });
        expect(colourAt(output, 0)).toEqual([30, 30, 30]);
        expect(colourAt(output, 1)).toEqual([220, 220, 220]);
    });
});

describe('colour by hue', () => {
    const allHues = () =>
        row(
            ...Array.from({ length: 720 }, (_, step) => {
                // HSV ramp at full saturation and value, half a degree a step
                const h = step / 2 / 60;
                const x = 1 - Math.abs((h % 2) - 1);
                const [r, g, b] = [
                    [1, x, 0],
                    [x, 1, 0],
                    [0, 1, x],
                    [0, x, 1],
                    [x, 0, 1],
                    [1, 0, x],
                ][Math.floor(h)];

                return [r * 255, g * 255, b * 255];
            }),
        );

    it('leaves greys entirely alone at the strongest settings', () => {
        const hsl = Object.fromEntries(
            [
                'red',
                'orange',
                'yellow',
                'green',
                'aqua',
                'blue',
                'purple',
                'magenta',
            ].map((band) => [
                band,
                { hue: 100, saturation: 100, luminance: 100 },
            ]),
        );

        same(gradePixels(greys(), { hsl }), greys());
    });

    it('barely touches what is almost grey', () => {
        const done = gradePixels(row([128, 131, 128], [100, 100, 104]), {
            hsl: {
                green: { saturation: 100, luminance: 100 },
                blue: { saturation: 100, luminance: 100 },
            },
        });

        expect(
            mostChange(done, row([128, 131, 128], [100, 100, 104])),
        ).toBeLessThanOrEqual(1);
    });

    it('a band moves its own hue and leaves a far hue exactly alone', () => {
        const picture = row([255, 0, 0], [0, 255, 0], [0, 0, 255]);
        const done = gradePixels(picture, {
            hsl: { red: { saturation: -100 } },
        });

        // Pure red, HSL lightness a half: all saturation gone is mid grey
        const [r, g, b] = colourAt(done, 0);
        expect(r).toBe(g);
        expect(g).toBe(b);
        expect(r).toBe(128);
        expect(colourAt(done, 1)).toEqual([0, 255, 0]);
        expect(colourAt(done, 2)).toEqual([0, 0, 255]);
    });

    it('turns a hue at most 30 degrees, and its luminance moves towards black or white', () => {
        // Blue, 240, turned +100 is 270: as much red as half of blue
        expect(
            colourAt(
                gradePixels(row([0, 0, 255]), { hsl: { blue: { hue: 100 } } }),
                0,
            ),
        ).toEqual([128, 0, 255]);

        const lighter = colourAt(
            gradePixels(row([0, 0, 255]), {
                hsl: { blue: { luminance: 100 } },
            }),
            0,
        );
        const darker = colourAt(
            gradePixels(row([0, 0, 255]), {
                hsl: { blue: { luminance: -100 } },
            }),
            0,
        );

        expect(lighter[0]).toBeGreaterThan(100);
        expect(lighter[2]).toBe(255);
        expect(darker[0]).toBe(0);
        expect(darker[2]).toBeLessThan(120);
    });

    it('reaches no further than the bands either side', () => {
        const done = gradePixels(allHues(), {
            hsl: { green: { saturation: -100 } },
        });
        const start = allHues();

        for (let step = 0; step < 720; step++) {
            const hue = step / 2;
            const moved = mostChange(
                { ...start, data: start.data.slice(step * 4, step * 4 + 4) },
                { ...done, data: done.data.slice(step * 4, step * 4 + 4) },
            );

            // Green's neighbours are yellow at 60 and aqua at 180
            if (hue <= 59 || hue >= 181) {
                expect([hue, moved]).toEqual([hue, 0]);
            }

            if (hue >= 90 && hue <= 150) {
                expect(moved).toBeGreaterThan(30);
            }
        }
    });

    it('shows no hard edge in a smooth run of hues, at any band’s full strength', () => {
        // Half a degree on a pure-hue ramp moves a channel 2.1 levels by itself.
        // The band's change adds to that as its share eases in, over 15 to 30
        // degrees; cut off hard, -80 saturation would jump over 100 levels at once
        for (const band of [
            'red',
            'orange',
            'green',
            'blue',
            'magenta',
        ] as const) {
            const done = gradePixels(allHues(), {
                hsl: { [band]: { hue: 60, saturation: -80, luminance: 50 } },
            });
            let jump = 0;

            for (let step = 1; step < 720; step++) {
                for (let channel = 0; channel < 3; channel++) {
                    jump = Math.max(
                        jump,
                        Math.abs(
                            done.data[step * 4 + channel] -
                                done.data[(step - 1) * 4 + channel],
                        ),
                    );
                }
            }

            expect(jump).toBeLessThanOrEqual(10);
        }
    });
});

describe('sharpening', () => {
    /** A dark and a light half with an edge between. */
    const edge = (width = 40, height = 8, colour = [1, 1, 1]) => {
        const data = new Uint8ClampedArray(width * height * 4);

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const v = x < width / 2 ? 80 : 160;
                const i = (y * width + x) * 4;
                data[i] = v * colour[0];
                data[i + 1] = v * colour[1];
                data[i + 2] = v * colour[2];
                data[i + 3] = 255;
            }
        }

        return { data, width, height };
    };

    it('at amount 0 changes nothing', () => {
        same(
            sharpenPixels(edge(), { amount: 0, radius: 3, threshold: 0 }),
            edge(),
        );
    });

    it('with a threshold above the local contrast changes nothing', () => {
        // The edge is 80 levels: the difference from its blur at most 40ish
        same(
            sharpenPixels(edge(), { amount: 300, radius: 2, threshold: 50 }),
            edge(),
        );
    });

    it('steepens an edge, darker on its dark side and lighter on its light', () => {
        const done = sharpenPixels(edge(), { amount: 100, radius: 1 });
        const y = 4 * 40;

        expect(done.data[(y + 19) * 4]).toBeLessThan(80 - 10);
        expect(done.data[(y + 20) * 4]).toBeGreaterThan(160 + 10);
        // Far from the edge, flat stays flat
        expect(done.data[(y + 5) * 4]).toBe(80);
        expect(done.data[(y + 35) * 4]).toBe(160);
    });

    it('works on luminance only: greys stay neutral and colours get no fringe', () => {
        const grey = sharpenPixels(edge(), { amount: 200, radius: 1.5 });

        for (let i = 0; i < grey.data.length; i += 4) {
            expect(grey.data[i]).toBe(grey.data[i + 1]);
            expect(grey.data[i]).toBe(grey.data[i + 2]);
        }

        // A coloured edge: the differences between channels hold, so no pixel
        // gets a colour neither side had, unless a channel hits a limit
        const start = edge(40, 8, [1, 0.7, 0.4]);
        const done = sharpenPixels(copyOf(start), { amount: 60, radius: 1 });

        for (let i = 0; i < done.data.length; i += 4) {
            const gaps = [
                done.data[i] -
                    done.data[i + 1] -
                    (start.data[i] - start.data[i + 1]),
                done.data[i + 1] -
                    done.data[i + 2] -
                    (start.data[i + 1] - start.data[i + 2]),
            ];

            expect(Math.abs(gaps[0])).toBeLessThanOrEqual(1);
            expect(Math.abs(gaps[1])).toBeLessThanOrEqual(1);
        }
    });

    it('looks alike in a preview a quarter the size, radius scaled with it', () => {
        // A photo's soft edge at the saved size, with the preview made from it
        // by averaging, as a browser draws it smaller
        const width = 640;
        const saved: Pixels = {
            data: new Uint8ClampedArray(width * 16 * 4),
            width,
            height: 16,
        };

        for (let y = 0; y < 16; y++) {
            for (let x = 0; x < width; x++) {
                const v = 70 + 100 / (1 + Math.exp((width / 2 - x - 0.5) / 2));
                const i = (y * width + x) * 4;
                saved.data[i] = saved.data[i + 1] = saved.data[i + 2] = v;
                saved.data[i + 3] = 255;
            }
        }

        const shrunk = (from: Pixels): Pixels => {
            const across = from.width / 4;
            const down = from.height / 4;
            const data = new Uint8ClampedArray(across * down * 4);

            for (let y = 0; y < down; y++) {
                for (let x = 0; x < across; x++) {
                    for (let channel = 0; channel < 4; channel++) {
                        let sum = 0;

                        for (let dy = 0; dy < 4; dy++) {
                            for (let dx = 0; dx < 4; dx++) {
                                sum +=
                                    from.data[
                                        ((y * 4 + dy) * from.width +
                                            x * 4 +
                                            dx) *
                                            4 +
                                            channel
                                    ];
                            }
                        }

                        data[(y * across + x) * 4 + channel] = sum / 16;
                    }
                }
            }

            return { data, width: across, height: down };
        };

        for (const radius of [1, 2, 4]) {
            const settings = { amount: 150, radius };
            const preview = sharpenPixels(shrunk(saved), settings, 0.25);
            const seen = shrunk(sharpenPixels(copyOf(saved), settings));

            // The preview is, level for level, the saved picture made small
            expect(mostChange(preview, seen)).toBeLessThanOrEqual(3);

            if (radius === 4) {
                // And past both sides of the edge, so it is sharpening at all
                let most = 0;
                let least = 255;

                for (let x = 0; x < seen.width; x++) {
                    most = Math.max(most, seen.data[(seen.width + x) * 4]);
                    least = Math.min(least, seen.data[(seen.width + x) * 4]);
                }

                expect(most).toBeGreaterThan(175);
                expect(least).toBeLessThan(65);
            }
        }
    });

    it('grows no dark halo round a see-through part', () => {
        // Light opaque beside see-through, which a browser gives as black
        const data = new Uint8ClampedArray(20 * 4);

        for (let x = 0; x < 20; x++) {
            if (x >= 10) {
                data.set([200, 200, 200, 255], x * 4);
            }
        }

        const done = sharpenPixels(
            { data, width: 20, height: 1 },
            { amount: 300, radius: 2 },
        );

        expect(done.data[10 * 4]).toBe(200);
        expect(done.data[3]).toBe(0);
    });
});

describe('noise reduction', () => {
    const spread = (values: number[]) => {
        const mean = values.reduce((sum, v) => sum + v, 0) / values.length;

        return Math.sqrt(
            values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length,
        );
    };

    /** A flat colour with noise on it, equal on all channels or independent on each. */
    const noisy = (
        kind: 'luminance' | 'colour',
        base = 128,
        size = 64,
    ): Pixels => {
        const noise = speckled(size, size, 11);
        const data = new Uint8ClampedArray(size * size * 4);

        for (let i = 0; i < data.length; i += 4) {
            const a = (noise.data[i] - 128) / 16;
            const b = (noise.data[i + 1] - 128) / 16;
            const c = (noise.data[i + 2] - 128) / 16;
            const each = kind === 'luminance' ? [a, a, a] : [a, b, c];

            data[i] = base + each[0];
            data[i + 1] = base + each[1];
            data[i + 2] = base + each[2];
            data[i + 3] = 255;
        }

        return { data, width: size, height: size };
    };
    const channelOf = ({ data }: Pixels, channel: number) =>
        Array.from(data.filter((_, i) => i % 4 === channel));

    it('at 0 changes nothing', () => {
        const picture = speckled(16, 16);

        same(
            reduceNoise(copyOf(picture), { luminance: 0, colour: 0 }),
            picture,
        );
    });

    it('a flat picture stays exactly as it was', () => {
        const flat = row(...Array.from({ length: 100 }, () => [90, 140, 200]));

        same(reduceNoise(copyOf(flat), { luminance: 100, colour: 100 }), flat);
    });

    it('takes grain out, keeping greys neutral', () => {
        const start = noisy('luminance');
        const done = reduceNoise(copyOf(start), { luminance: 80 });

        expect(spread(channelOf(done, 0))).toBeLessThan(
            spread(channelOf(start, 0)) * 0.6,
        );

        for (let i = 0; i < done.data.length; i += 4) {
            expect(
                Math.abs(done.data[i] - done.data[i + 1]),
            ).toBeLessThanOrEqual(1);
            expect(
                Math.abs(done.data[i] - done.data[i + 2]),
            ).toBeLessThanOrEqual(1);
        }
    });

    it('takes colour speckle out and leaves luma’s average where it was', () => {
        const start = noisy('colour');
        const done = reduceNoise(copyOf(start), { colour: 100 });
        const redMinusGreen = ({ data }: Pixels) => {
            const values: number[] = [];

            for (let i = 0; i < data.length; i += 4) {
                values.push(data[i] - data[i + 1]);
            }

            return values;
        };

        expect(spread(redMinusGreen(done))).toBeLessThan(
            spread(redMinusGreen(start)) * 0.5,
        );
        expect(
            Math.abs(
                spread(channelOf(done, 1)) === 0
                    ? 0
                    : channelOf(done, 1).reduce((s, v) => s + v, 0) /
                          (64 * 64) -
                          channelOf(start, 1).reduce((s, v) => s + v, 0) /
                              (64 * 64),
            ),
        ).toBeLessThan(1);
    });

    it('holds an edge far stronger than the noise', () => {
        const data = new Uint8ClampedArray(40 * 8 * 4);

        for (let y = 0; y < 8; y++) {
            for (let x = 0; x < 40; x++) {
                const v = x < 20 ? 60 : 200;
                data.set([v, v, v, 255], (y * 40 + x) * 4);
            }
        }

        const done = reduceNoise(
            { data, width: 40, height: 8 },
            { luminance: 100, colour: 100 },
        );

        expect(done.data[(4 * 40 + 19) * 4]).toBeLessThanOrEqual(61);
        expect(done.data[(4 * 40 + 20) * 4]).toBeGreaterThanOrEqual(199);
    });
});

describe('defaults and old edits', () => {
    const allDefaults: PhotoExpert = {
        exposure: 0,
        highlights: 0,
        shadows: 0,
        whites: 0,
        blacks: 0,
        temperature: 0,
        tint: 0,
        curves: {
            rgb: [
                { x: 0, y: 0 },
                { x: 1, y: 1 },
            ],
        },
        levels: {
            inBlack: 0,
            gamma: 1,
            inWhite: 255,
            outBlack: 0,
            outWhite: 255,
        },
        hsl: { blue: { hue: 0, saturation: 0, luminance: 0 } },
        sharpen: { amount: 0, radius: 1, threshold: 0 },
        noise: { luminance: 0, colour: 0 },
        format: 'original',
        quality: 92,
    };

    it('change no pixel at all, set out in full or left out', () => {
        const picture = speckled(32, 32);

        same(
            adjustPixels(copyOf(picture), { ...UNEDITED, expert: allDefaults }),
            picture,
        );
        same(adjustPixels(copyOf(picture), UNEDITED), picture);
    });

    it('add nothing to what the simple sliders do', () => {
        const light = {
            ...UNEDITED,
            brightness: 120,
            contrast: 90,
            warmth: 20,
        };
        const picture = speckled(32, 32);

        same(
            adjustPixels(copyOf(picture), { ...light, expert: allDefaults }),
            adjustPixels(copyOf(picture), light),
        );
    });

    it('come to nothing, so a saved edit has no `expert` at all', () => {
        expect(cleanExpert(allDefaults)).toBeUndefined();
        expect(cleanExpert(null)).toBeUndefined();
        expect(isUnedited({ ...UNEDITED, expert: allDefaults })).toBe(true);
        expect('expert' in fullEdit({ rotate: 90, expert: allDefaults })).toBe(
            false,
        );
        expect('expert' in fullEdit({ rotate: 90 })).toBe(false);
        // A form would send undefined as a word
        expect('expert' in withExpert(UNEDITED, { exposure: 0 })).toBe(false);
        expect(
            'expert' in
                withExpert(
                    { ...UNEDITED, expert: { exposure: 1 } },
                    { exposure: 0 },
                ),
        ).toBe(false);
    });

    it('an edit saved before any of this opens as it was', () => {
        const before = {
            crop: { x: 0, y: 0, width: 1, height: 1 },
            rotate: 90,
            flipX: false,
            flipY: false,
            brightness: 110,
            contrast: 100,
            saturation: 100,
            warmth: 0,
            vignette: 0,
            hidden: [],
            angle: 0,
            shape: 'rect',
            maxSide: 1600,
            marks: [],
        } as unknown as PhotoEdit;
        const opened = fullEdit(before);

        expect(opened.brightness).toBe(110);
        expect(opened.maxSide).toBe(1600);
        expect(opened.expert).toBeUndefined();
    });

    it('anything set counts as an edit and is kept, the rest dropped', () => {
        const set = withExpert(UNEDITED, {
            exposure: 0.5,
            tint: 0,
            quality: 70,
        });

        expect(set.expert).toEqual({ exposure: 0.5, quality: 70 });
        expect(isUnedited(set)).toBe(false);
        expect(isUnedited({ ...UNEDITED, expert: { format: 'webp' } })).toBe(
            false,
        );
        expect(fullEdit(set).expert).toEqual({ exposure: 0.5, quality: 70 });
        // The tone is all listed, so none is forgotten when reading one back
        expect(TONE_KEYS).toHaveLength(7);
    });
});

describe('how the slow part waits', () => {
    it('quick leaves noise and sharpening out, and the rest in', () => {
        const picture = speckled(24, 24);
        const expert: PhotoExpert = {
            exposure: 0.5,
            sharpen: { amount: 200 },
            noise: { luminance: 50 },
        };
        const quick = adjustPixels(
            copyOf(picture),
            { ...UNEDITED, expert },
            undefined,
            { quick: true },
        );
        const full = adjustPixels(copyOf(picture), { ...UNEDITED, expert });

        same(quick, gradePixels(copyOf(picture), { exposure: 0.5 }));
        expect(mostChange(quick, full)).toBeGreaterThan(5);
    });
});

describe('the histogram', () => {
    it('counts each channel at its level, and nothing else', () => {
        const counted = histogramOf(row([10, 20, 30], [10, 21, 255]));

        expect(counted.total).toBe(2);
        expect(counted.r[10]).toBe(2);
        expect(counted.g[20]).toBe(1);
        expect(counted.g[21]).toBe(1);
        expect(counted.b[30]).toBe(1);
        expect(counted.b[255]).toBe(1);
        expect(counted.r.reduce((sum, n) => sum + n, 0)).toBe(2);
    });

    it('counts only what the crop and its shape keep', () => {
        const picture = row(...Array.from({ length: 10 }, (_, x) => [x, x, x]));
        const counted = histogramOf(picture, {
            x: 2,
            y: 0,
            width: 3,
            height: 1,
        });

        expect(counted.total).toBe(3);
        expect([counted.r[2], counted.r[3], counted.r[4]]).toEqual([1, 1, 1]);
        expect(counted.r[0]).toBe(0);

        // A circle in a square leaves its corners out: a quarter or so less
        const square = speckled(40, 40);
        const round = histogramOf(
            square,
            { x: 0, y: 0, width: 40, height: 40 },
            'circle',
        );

        expect(round.total / 1600).toBeCloseTo(Math.PI / 4, 1);
    });

    it('still has the shape of a large picture, reading fewer of its pixels', () => {
        const width = 1000;
        const height = 1000;
        const data = new Uint8ClampedArray(width * height * 4);

        for (let i = 0; i < data.length; i += 4) {
            data[i] = data[i + 1] = data[i + 2] = i % 8 ? 200 : 40;
            data[i + 3] = 255;
        }

        const counted = histogramOf({ data, width, height });

        expect(counted.total).toBeLessThanOrEqual(250_000);
        expect(counted.total).toBeGreaterThan(100_000);
    });

    it('leaves see-through pixels out', () => {
        const picture = row([1, 1, 1], [2, 2, 2]);
        picture.data[3] = 0;

        expect(histogramOf(picture).total).toBe(1);
    });
});

describe('the exact side and the file type', () => {
    const size = { width: 4000, height: 3000 };

    it('saves at exactly the longest side asked, whatever the number', () => {
        for (const maxSide of [37, 999, 1234, 1600, 3999]) {
            const edit = { ...UNEDITED, maxSide };
            const out = outputSize(
                size,
                edit,
                saveScale(size, edit, 'image/jpeg'),
            );

            expect(Math.max(out.width, out.height)).toBe(maxSide);
        }
    });

    it('holds to that side through a crop and a turn', () => {
        const edit: PhotoEdit = {
            ...UNEDITED,
            maxSide: 1234,
            rotate: 90,
            crop: { x: 0.11, y: 0.07, width: 0.613, height: 0.377 },
        };
        const out = outputSize(size, edit, saveScale(size, edit, 'image/jpeg'));

        expect(Math.max(out.width, out.height)).toBe(1234);
    });

    it('is never made larger than the picture', () => {
        const edit = { ...UNEDITED, maxSide: 9000 };
        const out = outputSize(size, edit, saveScale(size, edit, 'image/jpeg'));

        expect(out).toEqual({ width: 4000, height: 3000 });
    });

    it('is the type chosen, a see-through shape ruling out JPEG', () => {
        expect(outputType('image/png', 'rect', 'jpeg')).toBe('image/jpeg');
        expect(outputType('image/jpeg', 'rect', 'png')).toBe('image/png');
        expect(outputType('image/jpeg', 'rect', 'webp')).toBe('image/webp');
        expect(outputType('image/jpeg', 'circle', 'jpeg')).toBe('image/png');
        expect(outputType('image/jpeg', 'rounded', 'webp')).toBe('image/webp');
    });

    it('as the original is what it always was', () => {
        expect(outputType('image/jpeg')).toBe('image/jpeg');
        expect(outputType('image/jpeg', 'circle')).toBe('image/png');
        expect(outputType('image/webp', 'circle')).toBe('image/webp');
        expect(outputType('image/png', 'rect', 'original')).toBe('image/png');
        expect(outputType('image/svg+xml')).toBe('image/png');
        expect(outputType(null)).toBe('image/png');
    });
});
