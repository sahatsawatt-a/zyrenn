// The small pictures a house's finishes wear (#140) -- planks, tiles and
// their grout, brick courses, concrete, carpet, roof tiles and sheet -- each
// drawn on a canvas from numbers that look random but are the same every
// time, and each finish's own colour for where nothing can be drawn.

/** A picture of a surface and how many metres across it stands for. */
export type Pattern = {
    size: number;
    px: number;
    paint: (
        g: CanvasRenderingContext2D,
        px: number,
        random: () => number,
    ) => void;
};

/** Numbers that look random but are the same each time: the same planks on every build. */
export const seeded = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;

    return seed / 4294967296;
};

/** Speckle over the whole picture: grain in concrete, plaster and grass. */
const speckle = (
    g: CanvasRenderingContext2D,
    px: number,
    random: () => number,
    colours: string[],
    count: number,
    size: number,
) => {
    for (let i = 0; i < count; i++) {
        g.fillStyle = colours[Math.floor(random() * colours.length)];
        g.globalAlpha = 0.08 + random() * 0.12;
        const s = size * (0.5 + random());
        g.fillRect(random() * px, random() * px, s, s);
    }

    g.globalAlpha = 1;
};

export const PATTERNS: Record<string, Pattern> = {
    // Planks 15 cm wide, their ends staggered, grain along them
    wood: {
        size: 1.2,
        px: 512,
        paint: (g, px, random) => {
            const plank = px / 8;
            // Oak: planks close in tone, as a laid floor is, grain doing the rest
            const tones = [
                '#a9845d',
                '#a5805a',
                '#ac8760',
                '#a27d57',
                '#a7835c',
            ];

            for (let row = 0; row < 8; row++) {
                let x = -random() * px * 0.5;

                while (x < px) {
                    const long = px * (0.5 + random() * 0.45);
                    g.fillStyle = tones[Math.floor(random() * tones.length)];
                    g.fillRect(x, row * plank, long, plank);
                    g.strokeStyle = 'rgba(60,35,15,0.12)';

                    for (let line = 0; line < 6; line++) {
                        const y = row * plank + random() * plank;
                        g.beginPath();
                        g.moveTo(x, y);
                        g.bezierCurveTo(
                            x + long / 3,
                            y + random() * 4 - 2,
                            x + (2 * long) / 3,
                            y + random() * 4 - 2,
                            x + long,
                            y,
                        );
                        g.stroke();
                    }

                    g.fillStyle = 'rgba(40,25,10,0.5)';
                    g.fillRect(x, row * plank, 1.5, plank);
                    x += long;
                }

                g.fillStyle = 'rgba(40,25,10,0.45)';
                g.fillRect(0, row * plank, px, 1.5);
            }
        },
    },
    // Vinyl: planks again, paler and finer
    vinyl: {
        size: 1.2,
        px: 512,
        paint: (g, px, random) => {
            const plank = px / 6;
            const tones = ['#cdbb9f', '#c4b193', '#d4c3a8', '#c8b598'];

            for (let row = 0; row < 6; row++) {
                let x = -random() * px * 0.5;

                while (x < px) {
                    const long = px * (0.5 + random() * 0.4);
                    g.fillStyle = tones[Math.floor(random() * tones.length)];
                    g.fillRect(x, row * plank, long, plank);
                    g.fillStyle = 'rgba(80,60,40,0.25)';
                    g.fillRect(x, row * plank, 1, plank);
                    x += long;
                }

                g.fillStyle = 'rgba(80,60,40,0.3)';
                g.fillRect(0, row * plank, px, 1);
            }

            speckle(g, px, random, ['#8a7558', '#e8dcc6'], 600, 2);
        },
    },
    // 60 cm tiles, 3 mm grout
    tile: {
        size: 1.2,
        px: 512,
        paint: (g, px, random) => {
            g.fillStyle = '#b9b4ab';
            g.fillRect(0, 0, px, px);
            const tile = px / 2;
            const grout = 2;

            for (let i = 0; i < 2; i++) {
                for (let j = 0; j < 2; j++) {
                    const shade = 228 + Math.floor(random() * 10);
                    g.fillStyle = `rgb(${shade},${shade - 3},${shade - 8})`;
                    g.fillRect(
                        i * tile + grout,
                        j * tile + grout,
                        tile - grout * 2,
                        tile - grout * 2,
                    );
                }
            }

            speckle(g, px, random, ['#cfc8bc', '#f4f1ea'], 900, 3);
        },
    },
    // Marble slabs, 60 cm, with veins
    marble: {
        size: 1.2,
        px: 512,
        paint: (g, px, random) => {
            g.fillStyle = '#efede8';
            g.fillRect(0, 0, px, px);
            g.lineWidth = 1.2;

            for (let vein = 0; vein < 14; vein++) {
                g.strokeStyle = `rgba(120,120,125,${0.1 + random() * 0.25})`;
                g.beginPath();
                let x = random() * px;
                let y = random() * px;
                g.moveTo(x, y);

                for (let step = 0; step < 8; step++) {
                    x += (random() - 0.3) * 80;
                    y += (random() - 0.5) * 80;
                    g.lineTo(x, y);
                }

                g.stroke();
            }

            g.fillStyle = 'rgba(150,145,140,0.6)';
            g.fillRect(0, 0, px, 1);
            g.fillRect(0, px / 2, px, 1);
            g.fillRect(0, 0, 1, px);
            g.fillRect(px / 2, 0, 1, px);
        },
    },
    // Bricks 24 × 8 cm with their mortar, each course half a brick on
    brick: {
        size: 0.96,
        px: 512,
        paint: (g, px, random) => {
            g.fillStyle = '#cfc6b8';
            g.fillRect(0, 0, px, px);
            const course = px / 12;
            const long = px / 4;
            const joint = 3;

            for (let row = 0; row < 12; row++) {
                const shift = row % 2 ? long / 2 : 0;

                for (let k = -1; k < 5; k++) {
                    const r = 150 + Math.floor(random() * 40);
                    g.fillStyle = `rgb(${r},${Math.floor(r * 0.42)},${Math.floor(r * 0.3)})`;
                    g.fillRect(
                        k * long + shift + joint / 2,
                        row * course + joint / 2,
                        long - joint,
                        course - joint,
                    );
                }
            }

            speckle(g, px, random, ['#5a2a1a', '#e0b090'], 1500, 2);
        },
    },
    // Flagstones of a few sizes
    stone: {
        size: 1.6,
        px: 512,
        paint: (g, px, random) => {
            g.fillStyle = '#7d786f';
            g.fillRect(0, 0, px, px);
            const rows = [0, 0.3, 0.55, 0.8, 1].map((f) => f * px);

            for (let row = 0; row < rows.length - 1; row++) {
                let x = 0;

                while (x < px) {
                    const wide = px * (0.2 + random() * 0.25);
                    const shade = 140 + Math.floor(random() * 50);
                    g.fillStyle = `rgb(${shade},${shade - 4},${shade - 12})`;
                    g.fillRect(
                        x + 3,
                        rows[row] + 3,
                        Math.min(wide, px - x) - 6,
                        rows[row + 1] - rows[row] - 6,
                    );
                    x += wide;
                }
            }

            speckle(g, px, random, ['#4a4640', '#d8d2c6'], 1500, 3);
        },
    },
    concrete: {
        size: 2,
        px: 256,
        paint: (g, px, random) => {
            g.fillStyle = '#a5a29c';
            g.fillRect(0, 0, px, px);
            speckle(g, px, random, ['#7d7a74', '#c4c1ba', '#8f8b84'], 2500, 3);
        },
    },
    plaster: {
        size: 2,
        px: 256,
        paint: (g, px, random) => {
            g.fillStyle = '#ffffff';
            g.fillRect(0, 0, px, px);
            speckle(g, px, random, ['#d8d8d8', '#ececec'], 1800, 4);
        },
    },
    carpet: {
        size: 1,
        px: 256,
        paint: (g, px, random) => {
            g.fillStyle = '#b8ad9c';
            g.fillRect(0, 0, px, px);
            speckle(
                g,
                px,
                random,
                ['#8f8676', '#d2c8b6', '#a39886'],
                5000,
                1.5,
            );
        },
    },
    grass: {
        size: 4,
        px: 256,
        paint: (g, px, random) => {
            g.fillStyle = '#6f8f4e';
            g.fillRect(0, 0, px, px);
            speckle(
                g,
                px,
                random,
                ['#56763a', '#86a35f', '#5f7f45', '#9aae6a'],
                6000,
                3,
            );
        },
    },
    // Clay roof tiles: rows of rounded ends, 30 cm across, 40 cm a row
    'roof-tile': {
        size: 1.2,
        px: 512,
        paint: (g, px, random) => {
            const row = px / 3;
            const tile = px / 4;

            for (let r = 0; r < 3; r++) {
                for (let k = -1; k < 5; k++) {
                    const shade = 160 + Math.floor(random() * 40);
                    const x = k * tile + (r % 2 ? tile / 2 : 0);
                    const fill = g.createLinearGradient(x, 0, x + tile, 0);
                    fill.addColorStop(
                        0,
                        `rgb(${shade - 40},${Math.floor(shade * 0.38)},${Math.floor(shade * 0.25)})`,
                    );
                    fill.addColorStop(
                        0.5,
                        `rgb(${shade},${Math.floor(shade * 0.5)},${Math.floor(shade * 0.32)})`,
                    );
                    fill.addColorStop(
                        1,
                        `rgb(${shade - 40},${Math.floor(shade * 0.38)},${Math.floor(shade * 0.25)})`,
                    );
                    g.fillStyle = fill;
                    g.fillRect(x, r * row, tile, row);
                }

                g.fillStyle = 'rgba(40,15,5,0.55)';
                g.fillRect(0, r * row + row - 4, px, 4);
            }
        },
    },
    // Concrete roof tiles: as clay ones, grey and flatter
    'roof-concrete': {
        size: 1.2,
        px: 512,
        paint: (g, px, random) => {
            const row = px / 3;
            const tile = px / 4;

            for (let r = 0; r < 3; r++) {
                for (let k = -1; k < 5; k++) {
                    const shade = 105 + Math.floor(random() * 25);
                    g.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`;
                    g.fillRect(
                        k * tile + (r % 2 ? tile / 2 : 0) + 1,
                        r * row,
                        tile - 2,
                        row,
                    );
                }

                g.fillStyle = 'rgba(20,20,25,0.5)';
                g.fillRect(0, r * row + row - 4, px, 4);
            }
        },
    },
    // Wall cladding: corrugated sheet, ribs every 20 cm up the wall, pale so
    // its colour tints it
    'wall-metal': {
        size: 1,
        px: 256,
        paint: (g, px) => {
            const rib = px / 5;

            for (let k = 0; k < 5; k++) {
                const fill = g.createLinearGradient(
                    k * rib,
                    0,
                    (k + 1) * rib,
                    0,
                );
                fill.addColorStop(0, '#c9ccd1');
                fill.addColorStop(0.5, '#ffffff');
                fill.addColorStop(1, '#c9ccd1');
                g.fillStyle = fill;
                g.fillRect(k * rib, 0, rib, px);
            }
        },
    },
    // An insulated metal panel, as a storage unit's walls are: smooth, a seam
    // every metre across and fine ribs up it
    panel: {
        size: 2,
        px: 256,
        paint: (g, px) => {
            g.fillStyle = '#ffffff';
            g.fillRect(0, 0, px, px);
            g.fillStyle = 'rgba(0,0,0,0.04)';

            for (let x = 0; x < px; x += px / 16) {
                g.fillRect(x, 0, 2, px);
            }

            g.fillStyle = 'rgba(0,0,0,0.18)';
            g.fillRect(0, px / 2 - 1, px, 2);
            g.fillRect(0, px - 2, px, 2);
        },
    },
    // An office's carpet tiles: 50 cm squares of dark grey loop pile, laid
    // turned a quarter each (quarter-turn), so they read as tiles
    'carpet-tile': {
        size: 1,
        px: 256,
        paint: (g, px, random) => {
            const half = px / 2;

            for (let i = 0; i < 2; i++) {
                for (let j = 0; j < 2; j++) {
                    g.fillStyle = (i + j) % 2 ? '#5d6166' : '#62666b';
                    g.fillRect(i * half, j * half, half, half);
                    // Its pile: fine streaks, across or along by the tile
                    g.strokeStyle = 'rgba(40,42,46,0.22)';
                    g.lineWidth = 1;

                    for (let k = 0; k < 26; k++) {
                        const t = (k + random() * 0.6) * (half / 26);
                        g.beginPath();

                        if ((i + j) % 2) {
                            g.moveTo(i * half, j * half + t);
                            g.lineTo(i * half + half, j * half + t);
                        } else {
                            g.moveTo(i * half + t, j * half);
                            g.lineTo(i * half + t, j * half + half);
                        }

                        g.stroke();
                    }
                }
            }

            speckle(
                g,
                px,
                random,
                ['#4c5055', '#74787d', '#55595e'],
                3500,
                1.2,
            );
            g.fillStyle = 'rgba(30,32,35,0.35)';
            g.fillRect(0, 0, px, 1);
            g.fillRect(0, half, px, 1);
            g.fillRect(0, 0, 1, px);
            g.fillRect(half, 0, 1, px);
        },
    },
    // A storage unit's security mesh: welded steel wire in 5 cm squares,
    // the light through between (the rest of the picture is clear)
    'wire-mesh': {
        size: 0.4,
        px: 128,
        paint: (g, px) => {
            g.clearRect(0, 0, px, px);
            g.strokeStyle = '#c3c7cc';
            g.lineWidth = 3;
            const step = px / 8;

            for (let k = 0; k <= 8; k++) {
                g.beginPath();
                g.moveTo(k * step, 0);
                g.lineTo(k * step, px);
                g.moveTo(0, k * step);
                g.lineTo(px, k * step);
                g.stroke();
            }
        },
    },
    // A suspended ceiling: 60 cm mineral tiles, faintly pitted, in a thin
    // white grid
    'ceiling-grid': {
        size: 1.2,
        px: 256,
        paint: (g, px, random) => {
            g.fillStyle = '#f2f2ef';
            g.fillRect(0, 0, px, px);
            speckle(g, px, random, ['#e2e2de', '#d8d8d3'], 2200, 1.2);
            g.fillStyle = '#c9c9c4';
            g.fillRect(0, 0, px, 2);
            g.fillRect(0, px / 2 - 1, px, 2);
            g.fillRect(0, 0, 2, px);
            g.fillRect(px / 2 - 1, 0, 2, px);
        },
    },
    // Polished concrete: pale, faintly mottled
    polished: {
        size: 3,
        px: 256,
        paint: (g, px, random) => {
            g.fillStyle = '#c8cbcd';
            g.fillRect(0, 0, px, px);

            for (let k = 0; k < 40; k++) {
                const x = random() * px;
                const y = random() * px;
                const r = px * (0.05 + random() * 0.15);
                const blot = g.createRadialGradient(x, y, 0, x, y, r);
                blot.addColorStop(
                    0,
                    random() > 0.5
                        ? 'rgba(255,255,255,0.12)'
                        : 'rgba(120,120,120,0.08)',
                );
                blot.addColorStop(1, 'rgba(0,0,0,0)');
                g.fillStyle = blot;
                g.fillRect(x - r, y - r, r * 2, r * 2);
            }

            speckle(g, px, random, ['#b4b7b9', '#d6d8da'], 900, 2);
        },
    },
    // Corrugated metal: ribs every 20 cm, down the slope
    'roof-metal': {
        size: 1,
        px: 256,
        paint: (g, px) => {
            const rib = px / 5;

            for (let k = 0; k < 5; k++) {
                const fill = g.createLinearGradient(
                    k * rib,
                    0,
                    (k + 1) * rib,
                    0,
                );
                fill.addColorStop(0, '#5f6b78');
                fill.addColorStop(0.5, '#8794a2');
                fill.addColorStop(1, '#5f6b78');
                g.fillStyle = fill;
                g.fillRect(k * rib, 0, rib, px);
            }
        },
    },
    // Asphalt shingles, staggered tabs
    'roof-shingle': {
        size: 1,
        px: 256,
        paint: (g, px, random) => {
            const row = px / 7;
            const tab = px / 3;

            for (let r = 0; r < 7; r++) {
                for (let k = -1; k < 4; k++) {
                    const shade = 55 + Math.floor(random() * 25);
                    g.fillStyle = `rgb(${shade},${shade},${shade + 4})`;
                    g.fillRect(
                        k * tab + (r % 2 ? tab / 2 : 0) + 1,
                        r * row,
                        tab - 2,
                        row,
                    );
                }

                g.fillStyle = 'rgba(0,0,0,0.5)';
                g.fillRect(0, r * row + row - 2, px, 2);
            }

            speckle(g, px, random, ['#999', '#222'], 1500, 1.5);
        },
    },
};

/** Whether there is a page to draw pictures on. */
export const canDraw = () => typeof document !== 'undefined';

/** A finish's own colour, for when its picture can't be drawn. */
export function plainShade(name: string): string {
    return (
        (
            {
                brick: '#a5503a',
                concrete: '#a5a29c',
                polished: '#c8cbcd',
                'carpet-tile': '#5f6368',
                wood: '#a47a52',
                tile: '#e6e2da',
                marble: '#efede8',
                carpet: '#b8ad9c',
                vinyl: '#cdbb9f',
                stone: '#9a958b',
                'roof-tile': '#a8512f',
                'roof-metal': '#738090',
                'roof-concrete': '#6d7075',
                'roof-shingle': '#46464b',
            } as Record<string, string>
        )[name] ?? '#cccccc'
    );
}
