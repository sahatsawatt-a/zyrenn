// What a house's surfaces are made of in 3D (#140): each finish a plan can
// name -- a wall's paint or brick, a floor's tile or wood, a roof's tiles or
// metal -- as a material with a small picture of it drawn here (planks,
// tiles and their grout, brick courses, concrete), repeated at its real size:
// the house's geometry has its texture coordinates in metres (metreUv), so a
// 60 cm floor tile is 60 cm wherever it is. Pictures are drawn once a library
// and kept; a library is let go whole (dispose). Where there is no page to
// draw on (the unit tests, under Node) the materials are plain colours.
import {
    BufferAttribute,
    CanvasTexture,
    DoubleSide,
    MeshStandardMaterial,
    RepeatWrapping,
    SRGBColorSpace,
    Vector3,
} from 'three';
import type { BufferGeometry, Texture } from 'three';
import type { Finish, RoofFinish } from '@/features/floorplans/model';

/** A picture of a surface and how many metres across it stands for. */
type Pattern = {
    size: number;
    px: number;
    paint: (
        g: CanvasRenderingContext2D,
        px: number,
        random: () => number,
    ) => void;
};

/** Numbers that look random but are the same each time: the same planks on every build. */
const seeded = (seed: number) => () => {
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

const PATTERNS: Record<string, Pattern> = {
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

/** Which picture a finish wears, how rough it is and whether its own colour tints it. */
const FINISHES: Record<
    Finish,
    {
        pattern: string | null;
        roughness: number;
        tinted: boolean;
        colour?: string;
    }
> = {
    paint: { pattern: null, roughness: 0.85, tinted: true },
    plaster: { pattern: 'plaster', roughness: 0.95, tinted: true },
    brick: { pattern: 'brick', roughness: 0.9, tinted: false },
    concrete: { pattern: 'concrete', roughness: 0.9, tinted: false },
    wood: { pattern: 'wood', roughness: 0.55, tinted: false },
    tile: { pattern: 'tile', roughness: 0.3, tinted: false },
    marble: { pattern: 'marble', roughness: 0.2, tinted: false },
    carpet: { pattern: 'carpet', roughness: 1, tinted: false },
    vinyl: { pattern: 'vinyl', roughness: 0.5, tinted: false },
    stone: { pattern: 'stone', roughness: 0.85, tinted: false },
    // Corrugated sheet, its ribs running up the wall, in its colour
    metal: { pattern: 'wall-metal', roughness: 0.4, tinted: true },
    panel: { pattern: 'panel', roughness: 0.45, tinted: true },
    polished: { pattern: 'polished', roughness: 0.22, tinted: false },
    'carpet-tile': { pattern: 'carpet-tile', roughness: 1, tinted: false },
};

const ROOFS: Record<
    RoofFinish,
    { pattern: string; roughness: number; metalness: number }
> = {
    tile: { pattern: 'roof-tile', roughness: 0.75, metalness: 0 },
    metal: { pattern: 'roof-metal', roughness: 0.45, metalness: 0.6 },
    concrete: { pattern: 'roof-concrete', roughness: 0.85, metalness: 0 },
    shingle: { pattern: 'roof-shingle', roughness: 0.9, metalness: 0 },
};

/** Whether there is a page to draw pictures on. */
const canDraw = () => typeof document !== 'undefined';

/**
 * The materials one house view uses, made as they are first asked for and
 * kept: a rebuilt house (a wall moved) uses the same ones again.
 */
/** A sign's ground: deep navy, lighter toward the top, a lit cyan line along its foot. */
function brandGround(g: CanvasRenderingContext2D, W: number, H: number) {
    const ground = g.createLinearGradient(0, 0, 0, H);
    ground.addColorStop(0, '#18294a');
    ground.addColorStop(1, '#0b1424');
    g.fillStyle = ground;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#2fd0ff';
    g.fillRect(0, H - Math.max(4, H * 0.035), W, Math.max(4, H * 0.035));
}

/** The brand's mark: a shield in blue going to cyan, a white keyhole in it. */
function brandMark(
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
) {
    const fill = g.createLinearGradient(x, y, x + size, y + size);
    fill.addColorStop(0, '#1f6bff');
    fill.addColorStop(1, '#22c3ff');
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(x + size * 0.5, y);
    g.lineTo(x + size, y + size * 0.16);
    g.lineTo(x + size, y + size * 0.52);
    g.quadraticCurveTo(x + size, y + size * 0.86, x + size * 0.5, y + size);
    g.quadraticCurveTo(x, y + size * 0.86, x, y + size * 0.52);
    g.lineTo(x, y + size * 0.16);
    g.closePath();
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(x + size * 0.5, y + size * 0.42, size * 0.13, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(x + size * 0.45, y + size * 0.48);
    g.lineTo(x + size * 0.55, y + size * 0.48);
    g.lineTo(x + size * 0.6, y + size * 0.76);
    g.lineTo(x + size * 0.4, y + size * 0.76);
    g.closePath();
    g.fill();
}

/** Sets a bold sans font as large as `size` that keeps `text` within `room`, letters spaced by `spacing` em. */
function fitText(
    g: CanvasRenderingContext2D,
    text: string,
    room: number,
    size: number,
    weight: string,
    spacing: number,
) {
    let px = size;
    const set = () => {
        g.font = `${weight} ${px}px "Montserrat", "Helvetica Neue", Arial, sans-serif`;
        (
            g as CanvasRenderingContext2D & { letterSpacing?: string }
        ).letterSpacing = `${(px * spacing).toFixed(1)}px`;
    };
    set();

    while (px > 10 && g.measureText(text).width > room) {
        px -= 2;
        set();
    }
}

export class HouseMaterials {
    private textures = new Map<string, Texture>();
    /** Textures made for one material alone (a plate's words). */
    private extra: Texture[] = [];
    private materials = new Map<string, MeshStandardMaterial>();

    /** A finish's picture, drawn once; null where nothing can be drawn. */
    private texture(name: string): Texture | null {
        if (!canDraw()) {
            return null;
        }

        const kept = this.textures.get(name);

        if (kept) {
            return kept;
        }

        const pattern = PATTERNS[name];
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = pattern.px;
        const g = canvas.getContext('2d');

        if (!g) {
            return null;
        }

        pattern.paint(g, pattern.px, seeded(name.length * 7919 + pattern.px));
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.wrapS = texture.wrapT = RepeatWrapping;
        // Coordinates are in metres: one picture covers `size` of them
        texture.repeat.set(1 / pattern.size, 1 / pattern.size);
        texture.anisotropy = 4;
        texture.name = name;
        this.textures.set(name, texture);

        return texture;
    }

    private kept(
        key: string,
        make: () => MeshStandardMaterial,
    ): MeshStandardMaterial {
        let material = this.materials.get(key);

        if (!material) {
            material = make();
            material.name = key;
            this.materials.set(key, material);
        }

        return material;
    }

    /** A wall's or a floor's finish, painted `colour` where the finish takes a colour. */
    finish(finish: Finish, colour = '#f5f2ec'): MeshStandardMaterial {
        const look = FINISHES[finish] ?? FINISHES.paint;
        const key = look.tinted ? `${finish} ${colour.toLowerCase()}` : finish;

        return this.kept(key, () => {
            const map = look.pattern ? this.texture(look.pattern) : null;

            return new MeshStandardMaterial({
                color: look.tinted ? colour : '#ffffff',
                map,
                roughness: look.roughness,
                metalness: 0,
                // Untextured, a finish still has its own shade
                ...(!map && !look.tinted ? { color: plainShade(finish) } : {}),
            });
        });
    }

    /** A roof's covering. */
    roof(finish: RoofFinish): MeshStandardMaterial {
        const look = ROOFS[finish] ?? ROOFS.tile;

        return this.kept(`roof ${finish}`, () => {
            const map = this.texture(look.pattern);

            return new MeshStandardMaterial({
                color: map ? '#ffffff' : plainShade(look.pattern),
                map,
                roughness: look.roughness,
                metalness: look.metalness,
                // Seen from under the eaves too
                side: DoubleSide,
            });
        });
    }

    /** A plain colour: furniture, frames, fittings. */
    plain(
        colour: string,
        {
            roughness = 0.7,
            metalness = 0,
        }: { roughness?: number; metalness?: number } = {},
    ): MeshStandardMaterial {
        return this.kept(
            `plain ${colour.toLowerCase()} ${roughness} ${metalness}`,
            () =>
                new MeshStandardMaterial({
                    color: colour,
                    roughness,
                    metalness,
                }),
        );
    }

    /** A light of its own colour, glowing: an LED line, a reader's ring, a screen. */
    glow(colour: string, intensity = 2): MeshStandardMaterial {
        return this.kept(
            `glow ${colour.toLowerCase()} ${intensity}`,
            () =>
                new MeshStandardMaterial({
                    color: colour,
                    emissive: colour,
                    emissiveIntensity: intensity,
                    roughness: 0.4,
                }),
        );
    }

    /** A fence's fine steel mesh: dark, seen through as a veil from afar. */
    fenceMesh(colour = '#2a2e33'): MeshStandardMaterial {
        return this.kept(
            `fence mesh ${colour.toLowerCase()}`,
            () =>
                new MeshStandardMaterial({
                    color: colour,
                    roughness: 0.6,
                    metalness: 0.4,
                    transparent: true,
                    opacity: 0.55,
                    depthWrite: false,
                    side: DoubleSide,
                }),
        );
    }

    /** Window glass: seen through, catching a little of the sky. */
    glass(): MeshStandardMaterial {
        return this.kept(
            'glass',
            () =>
                new MeshStandardMaterial({
                    color: '#c9dde6',
                    roughness: 0.05,
                    metalness: 0,
                    transparent: true,
                    opacity: 0.22,
                    depthWrite: false,
                    side: DoubleSide,
                    envMapIntensity: 1.5,
                }),
        );
    }

    /** The ground round the house. */
    grass(): MeshStandardMaterial {
        return this.kept('grass', () => {
            const map = this.texture('grass');

            return new MeshStandardMaterial({
                color: map ? '#ffffff' : '#6f8f4e',
                map,
                roughness: 1,
            });
        });
    }

    /** A storage unit's ceiling of steel mesh: seen through, casting no shadow of its own. */
    wireMesh(): MeshStandardMaterial {
        return this.kept('wire mesh', () => {
            const map = this.texture('wire-mesh');

            return new MeshStandardMaterial({
                color: map ? '#ffffff' : '#c3c7cc',
                map,
                alphaTest: 0.5,
                transparent: !map,
                opacity: map ? 1 : 0.35,
                side: DoubleSide,
                roughness: 0.4,
                metalness: 0.6,
            });
        });
    }

    /** An office's suspended ceiling: 60 cm tiles in their grid. */
    ceilingGrid(): MeshStandardMaterial {
        return this.kept(
            'ceiling grid',
            () =>
                new MeshStandardMaterial({
                    color: '#ffffff',
                    map: this.texture('ceiling-grid'),
                    roughness: 0.95,
                }),
        );
    }

    /** A ceiling: white, seen from below only. */
    ceiling(): MeshStandardMaterial {
        return this.kept(
            'ceiling',
            () =>
                new MeshStandardMaterial({ color: '#f7f6f2', roughness: 0.95 }),
        );
    }

    /**
     * A unit's number plate: white letters on blue, as a storage hall's
     * are; plain blue where nothing can be drawn.
     */
    plate(text: string): MeshStandardMaterial {
        return this.kept(`plate ${text}`, () => {
            if (!canDraw()) {
                return new MeshStandardMaterial({ color: '#1f4fa8' });
            }

            const canvas = document.createElement('canvas');
            canvas.width = 224;
            canvas.height = 120;
            const g = canvas.getContext('2d');

            if (g) {
                g.fillStyle = '#1f4fa8';
                g.fillRect(0, 0, 224, 120);
                g.strokeStyle = '#ffffff';
                g.lineWidth = 6;
                g.strokeRect(8, 8, 208, 104);
                g.fillStyle = '#ffffff';
                g.font = 'bold 64px Arial, sans-serif';
                g.textAlign = 'center';
                g.textBaseline = 'middle';
                g.fillText(text.slice(0, 6), 112, 64);
            }

            const map = new CanvasTexture(canvas);
            map.colorSpace = SRGBColorSpace;
            this.extra.push(map);

            return new MeshStandardMaterial({
                map,
                roughness: 0.4,
                emissive: '#ffffff',
                emissiveMap: map,
                emissiveIntensity: 0.15,
            });
        });
    }

    /** A pylon sign's face: its words in yellow on navy, down it. */
    signFace(words: string): MeshStandardMaterial {
        return this.kept(`sign ${words}`, () => {
            if (!canDraw()) {
                return new MeshStandardMaterial({ color: '#0f1a2e' });
            }

            const W = 320;
            const H = 800;
            const canvas = document.createElement('canvas');
            canvas.width = W;
            canvas.height = H;
            const g = canvas.getContext('2d');

            if (g) {
                const [title, tagline] = words
                    .split('|')
                    .map((one) => one.trim());
                brandGround(g, W, H);
                brandMark(g, W * 0.25, 60, W * 0.5);
                g.fillStyle = '#ffffff';
                g.textAlign = 'center';
                g.textBaseline = 'middle';
                const lines = title.split(/\s+/).slice(0, 4);
                lines.forEach((line, k) => {
                    fitText(g, line, W * 0.84, 58, '800', 0.06);
                    g.fillText(line, W / 2, 330 + k * 72);
                });

                if (tagline) {
                    g.fillStyle = '#7fdcff';
                    tagline.split('·').forEach((line, k) => {
                        fitText(g, line.trim(), W * 0.84, 26, '600', 0.2);
                        g.fillText(
                            line.trim(),
                            W / 2,
                            330 + lines.length * 72 + 30 + k * 40,
                        );
                    });
                }
            }

            const map = new CanvasTexture(canvas);
            map.colorSpace = SRGBColorSpace;
            this.extra.push(map);

            return new MeshStandardMaterial({
                map,
                roughness: 0.4,
                emissive: '#ffffff',
                emissiveMap: map,
                emissiveIntensity: 0.6,
            });
        });
    }

    /**
     * A fascia sign's face: the box mark and the words in white on navy,
     * lit from behind so it reads at night.
     */
    fasciaFace(words: string, aspect = 5.12): MeshStandardMaterial {
        const H = 256;
        const W = Math.round(Math.min(4096, Math.max(256, H * aspect)));

        return this.kept(`fascia ${words} ${W}`, () => {
            if (!canDraw()) {
                return new MeshStandardMaterial({ color: '#0f1a2e' });
            }

            const canvas = document.createElement('canvas');
            canvas.width = W;
            canvas.height = H;
            const g = canvas.getContext('2d');

            if (g) {
                const [title, tagline] = words
                    .split('|')
                    .map((one) => one.trim());
                brandGround(g, W, H);
                const mark = H * 0.6;
                const pad = H * 0.2;
                brandMark(g, pad, (H - mark) / 2, mark);
                const left = pad * 2 + mark;
                const room = W - left - pad;
                g.textAlign = 'left';
                g.textBaseline = 'middle';
                g.fillStyle = '#ffffff';
                fitText(
                    g,
                    title,
                    room,
                    tagline ? H * 0.36 : H * 0.44,
                    '800',
                    0.06,
                );
                g.fillText(title, left, tagline ? H * 0.4 : H * 0.53);

                if (tagline) {
                    g.fillStyle = '#7fdcff';
                    fitText(g, tagline, room, H * 0.15, '600', 0.28);
                    g.fillText(tagline, left, H * 0.73);
                }
            }

            const map = new CanvasTexture(canvas);
            map.colorSpace = SRGBColorSpace;
            map.anisotropy = 8;
            this.extra.push(map);

            return new MeshStandardMaterial({
                map,
                roughness: 0.35,
                emissive: '#ffffff',
                emissiveMap: map,
                emissiveIntensity: 0.9,
            });
        });
    }

    /**
     * An abstract picture: a few calm fields of colour, a line or two,
     * the same for the same seed -- something a gallery would hang.
     */
    art(seed: string): MeshStandardMaterial {
        return this.kept(`art ${seed}`, () => {
            if (!canDraw()) {
                return new MeshStandardMaterial({ color: '#8a8f99' });
            }

            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 256;
            const g = canvas.getContext('2d');
            let hash = 0;

            for (const c of seed) {
                hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
            }

            const random = seeded(hash || 7);
            const palettes = [
                ['#e9e3d6', '#1f2a44', '#c8a165', '#7d8a8f'],
                ['#efe9df', '#3d4a3f', '#b8643e', '#d9c7a3'],
                ['#ece8e1', '#2f3338', '#8fa3b0', '#d6b37a'],
            ];
            const colours = palettes[hash % palettes.length];

            if (g) {
                g.fillStyle = colours[0];
                g.fillRect(0, 0, 256, 256);

                for (let k = 0; k < 4; k++) {
                    g.fillStyle = colours[1 + (k % 3)];
                    g.globalAlpha = 0.85;
                    const x = random() * 160;
                    const y = random() * 160;

                    if (k % 2) {
                        g.beginPath();
                        g.arc(
                            x + 48,
                            y + 48,
                            24 + random() * 50,
                            0,
                            Math.PI * 2,
                        );
                        g.fill();
                    } else {
                        g.fillRect(
                            x,
                            y,
                            50 + random() * 110,
                            30 + random() * 90,
                        );
                    }
                }

                g.globalAlpha = 1;
                g.strokeStyle = colours[1];
                g.lineWidth = 3;
                g.beginPath();
                g.moveTo(20, 40 + random() * 180);
                g.lineTo(236, 40 + random() * 180);
                g.stroke();
            }

            const map = new CanvasTexture(canvas);
            map.colorSpace = SRGBColorSpace;
            this.extra.push(map);

            return new MeshStandardMaterial({ map, roughness: 0.85 });
        });
    }

    /** Words painted on a floor: yellow, upright to one walking in. */
    floorWords(words: string): MeshStandardMaterial {
        return this.kept(`floor words ${words}`, () => {
            if (!canDraw()) {
                return new MeshStandardMaterial({
                    color: '#f2b90f',
                    transparent: true,
                    opacity: 0,
                });
            }

            const canvas = document.createElement('canvas');
            canvas.width = 512;
            canvas.height = 192;
            const g = canvas.getContext('2d');

            if (g) {
                g.clearRect(0, 0, 512, 192);
                g.fillStyle = '#f2b90f';
                g.font = 'bold 84px Arial, sans-serif';
                g.textAlign = 'center';
                g.textBaseline = 'middle';
                g.fillText(words.toUpperCase().slice(0, 14), 256, 100, 490);
            }

            const map = new CanvasTexture(canvas);
            map.colorSpace = SRGBColorSpace;
            this.extra.push(map);

            return new MeshStandardMaterial({
                map,
                transparent: true,
                roughness: 0.6,
                depthWrite: false,
            });
        });
    }

    /** A lift cage's mesh: see-through steel. */
    mesh(): MeshStandardMaterial {
        return this.kept(
            'mesh',
            () =>
                new MeshStandardMaterial({
                    color: '#8a929b',
                    metalness: 0.6,
                    roughness: 0.4,
                    transparent: true,
                    opacity: 0.35,
                }),
        );
    }

    /** A lamp's face, glowing. */
    lamp(): MeshStandardMaterial {
        return this.kept(
            'lamp',
            () =>
                new MeshStandardMaterial({
                    color: '#fffaf0',
                    emissive: '#fff4dc',
                    emissiveIntensity: 2.2,
                }),
        );
    }

    /** Structural concrete: slabs. */
    concrete(): MeshStandardMaterial {
        return this.finish('concrete');
    }

    dispose() {
        this.materials.forEach((material) => material.dispose());
        this.textures.forEach((texture) => texture.dispose());
        this.extra.forEach((texture) => texture.dispose());
        this.extra = [];
        this.materials.clear();
        this.textures.clear();
    }
}

/** A finish's own colour, for when its picture can't be drawn. */
function plainShade(name: string): string {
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

const normal = new Vector3();
const edge1 = new Vector3();
const edge2 = new Vector3();
const across = new Vector3();
const up = new Vector3();
const UP = new Vector3(0, 1, 0);

/**
 * Texture coordinates in metres for a geometry whose triangles each have
 * their own corners (not indexed): each face laid flat its own way -- a
 * floor by x and z, a wall along itself and up, a roof along its eaves and up
 * its slope -- so a picture's size in metres holds on every face whatever
 * way a wall runs. Also sets each face's normal.
 */
export function metreUv(geometry: BufferGeometry): BufferGeometry {
    const position = geometry.getAttribute('position');
    const count = position.count;
    const uv = new Float32Array(count * 2);
    const normals = new Float32Array(count * 3);
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();

    for (let i = 0; i + 2 < count; i += 3) {
        a.fromBufferAttribute(position, i);
        b.fromBufferAttribute(position, i + 1);
        c.fromBufferAttribute(position, i + 2);
        edge1.subVectors(b, a);
        edge2.subVectors(c, a);
        normal.crossVectors(edge1, edge2).normalize();

        const level = Math.abs(normal.y) > 0.999;

        if (!level) {
            // Along the face, level; then up it
            across.crossVectors(UP, normal).normalize();
            up.crossVectors(normal, across).normalize();
        }

        [a, b, c].forEach((p, k) => {
            const at = i + k;
            uv[at * 2] = level ? p.x : p.dot(across);
            uv[at * 2 + 1] = level ? -p.z : p.dot(up);
            normals[at * 3] = normal.x;
            normals[at * 3 + 1] = normal.y;
            normals[at * 3 + 2] = normal.z;
        });
    }

    geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    geometry.setAttribute('normal', new BufferAttribute(normals, 3));

    return geometry;
}
