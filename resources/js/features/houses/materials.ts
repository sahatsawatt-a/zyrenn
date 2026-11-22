// What a house's surfaces are made of in 3D (#140): each finish a plan can
// name -- a wall's paint or brick, a floor's tile or wood, a roof's tiles or
// metal -- as a material with a small picture of it drawn here (planks,
// tiles and their grout, brick courses, concrete), repeated at its real size:
// the house's geometry has its texture coordinates in metres (metreUv), so a
// 60 cm floor tile is 60 cm wherever it is. Pictures are drawn once a library
// and kept; a library is let go whole (dispose). Where there is no page to
// draw on (the unit tests, under Node) the materials are plain colours.
//
// The pictures are drawn in patterns.ts, those with words in signs.ts, and
// the texture coordinates worked out by metreUv.ts.
import {
    CanvasTexture,
    DoubleSide,
    MeshStandardMaterial,
    RepeatWrapping,
    SRGBColorSpace,
} from 'three';
import type { Texture } from 'three';
import type { Finish, RoofFinish } from '@/features/floorplans/model';
import { canDraw, PATTERNS, plainShade, seeded } from './patterns';
import {
    drawArt,
    drawFascia,
    drawFloorWords,
    drawPlate,
    drawSignFace,
} from './signs';

export { metreUv } from './metreUv';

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

/**
 * The materials one house view uses, made as they are first asked for and
 * kept: a rebuilt house (a wall moved) uses the same ones again.
 */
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
                drawPlate(g, text);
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
                drawSignFace(g, words, W, H);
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
                drawFascia(g, words, W, H);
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

            if (g) {
                drawArt(g, seed);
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
                drawFloorWords(g, words);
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
