// A worked-out design made solid: each part built by Manifold where its text
// puts it, copied and mirrored, then added to what is above it or, as a
// hole, cut from it. Gives back the meshes to draw -- the whole, each hole on
// its own to show faint, each part on its own to show which is chosen -- and
// how big and how heavy the whole comes to.
//
// A component -- another design used whole -- is built once for each time
// it is saved and kept for the page as triangles with its colours, so a
// board used in ten cases is worked out once. Ghosts are built but left out
// of the solid, so out of its file and its volume too.
import type {
    Manifold,
    ManifoldToplevel,
    MeshOptions,
} from 'manifold-3d/manifold';
import { evaluateDesign } from '../lang/evaluate';
import type { Part, Shape } from '../lang/evaluate';
import { UNITS, parseDesign } from '../lang/parse';
import type { Problem } from '../lang/parse';
import { loadManifold } from './manifold';
import { helix, sweep, through } from './sweep';
import { textOutlines } from './text';
import { systemDesigns } from '../system';
import { systemPartsLoaded } from '../system/edited';

type Disposable = { delete: () => void };
type Keep = <T extends Disposable>(m: T) => T;

/** Triangles, as Three.js and the file formats want them. */
export type MeshData = { positions: Float32Array; index: Uint32Array };

export type Built = {
    /** The design, solid; null when nothing is left. */
    solid: MeshData | null;
    /**
     * The solid again, a piece for each colour its parts asked for (null for
     * the design's own): the faces a part left, or a hole cut, are its.
     */
    pieces: { color: string | null; mesh: MeshData }[];
    /** Each part on its own, copies and all, by name. */
    parts: Record<string, MeshData>;
    holes: string[];
    /** Parts drawn see-through, by colour as the solid is, and not in it. */
    ghosts: {
        name: string;
        pieces: { color: string | null; mesh: MeshData }[];
    }[];
    /**
     * Parts of a see-through colour (#rrggbbaa), put together and drawn on
     * their own over the pieces, so what is inside them is seen -- an LED's
     * leads in its epoxy. They are in the solid, its box and volume too.
     */
    clears: {
        name: string;
        pieces: { color: string | null; mesh: MeshData }[];
    }[];
    /** In millimetres, Z up. */
    box: {
        min: [number, number, number];
        max: [number, number, number];
    } | null;
    /** Cubic millimetres. */
    volume: number;
    /** Its outside, in square millimetres: what a print's solid walls cover. */
    area: number;
    triangles: number;
    problems: Problem[];
};

/** Whether a colour is see-through: "#rrggbbaa", less than fully solid. */
export const seenThrough = (colour: string | null) =>
    !!colour && colour.length === 9 && !colour.toLowerCase().endsWith('ff');

/** PLA, grams in a cubic centimetre: a print's weight, roughly, if solid. */
export const PLA_DENSITY = 1.24;

/** Holes reach this far past what they cut, in mm, so no skin is left on a face. */
const PAST_MM = 0.01;

/** Round things' sides are no longer than this, in mm. */
const SIDE_MM = 0.4;

/** Other designs a design uses whole, by ref_id: each as it is saved. */
export type Components = Record<
    string,
    { title: string; source: string; revision: number }
>;

/** Designs inside designs, this deep at most. */
const DEEPEST = 8;

/**
 * A component built: its solid as triangles, each run of them marked by the
 * place in `colours` its colour is, and the millimetres to its unit.
 */
type MadeComponent = {
    mesh: MeshOptions | null;
    colours: (string | null)[];
    mm: number;
    problems: Problem[];
};

/**
 * A design as it is saved, in a word: its revision, and its text in short
 * -- a system part an admin changed may start again at revision 1.
 */
const versionOf = (ref: string, { source, revision }: Components[string]) => {
    let hash = 0x811c9dc5;

    for (let i = 0; i < source.length; i++) {
        hash = Math.imul(hash ^ source.charCodeAt(i), 0x01000193);
    }

    return `${ref}@${revision}:${(hash >>> 0).toString(36)}`;
};

/** Components built on this page, by versionOf. */
const madeComponents = new Map<string, Promise<MadeComponent>>();

/** Designs built on this page, the latest last: one opened again is there at once. */
const madeDesigns = new Map<string, Promise<Built>>();

/** How many designs built are kept. */
const KEEP_DESIGNS = 8;

type Assembly = {
    wasm: ManifoldToplevel;
    keep: Keep;
    components: Components;
    /** Each part's mark, and the colour it asked for. */
    colours: Map<number, string | null>;
};

/**
 * Build a design's parts, measured in `mmPerUnit` millimetres to a unit
 * (1 for mm, 1000 for metres): the box and volume come in its own units.
 * What it comes to is kept for the page, for the same parts again.
 */
export async function buildDesign(
    parts: Part[],
    mmPerUnit = 1,
    components: Components = {},
): Promise<Built> {
    // The system's designs as its admins left them, when the page has asked
    await systemPartsLoaded();
    const all = { ...systemDesigns(), ...components };
    // The same parts with the same designs in them come to the same thing
    const key = JSON.stringify([
        parts,
        mmPerUnit,
        Object.entries(all).map(([ref, design]) => versionOf(ref, design)),
    ]);
    let building = madeDesigns.get(key);

    if (building) {
        // The latest last, to be kept longest
        madeDesigns.delete(key);
    } else {
        building = build(parts, mmPerUnit, all);
        building.catch(() => madeDesigns.delete(key));
    }

    madeDesigns.set(key, building);

    for (const old of madeDesigns.keys()) {
        if (madeDesigns.size <= KEEP_DESIGNS) {
            break;
        }

        madeDesigns.delete(old);
    }

    return building;
}

async function build(
    parts: Part[],
    mmPerUnit: number,
    components: Components,
): Promise<Built> {
    const wasm = await loadManifold();
    // Everything Manifold makes lives in WebAssembly until it is let go
    const made: Disposable[] = [];
    const keep = <T extends Disposable>(m: T): T => (made.push(m), m);
    const problems: Problem[] = [];
    const meshes: Record<string, MeshData> = {};
    const ghosts: Built['ghosts'] = [];
    // The see-through parts, each as later holes leave it
    const seen: { name: string; shape: Manifold }[] = [];
    const assembly: Assembly = {
        wasm,
        keep,
        // The system's own designs too, which any design may use
        components,
        colours: new Map(),
    };

    try {
        const whole = await assemble(assembly, parts, mmPerUnit, [], problems, {
            meshes,
            ghosts,
            seen,
        });
        const opaque = whole && !whole.isEmpty() ? whole : null;
        const join = (shapes: (Manifold | null)[]) =>
            shapes.reduce<Manifold | null>(
                (sum, shape) =>
                    !shape
                        ? sum
                        : sum
                          ? keep(wasm.Manifold.union(sum, shape))
                          : shape,
                null,
            );
        // The see-through parts as one, so where they meet inside each
        // other -- a dome on a body -- no skin is drawn
        const through = join(seen.map(({ shape }) => shape));
        const clears = through
            ? [
                  {
                      name: seen.map(({ name }) => name).join(', '),
                      pieces: piecesOf(through, assembly.colours),
                  },
              ]
            : [];
        // The see-through parts are as much a part of it as the rest
        const all = join([opaque, through]);
        const solid = all && !all.isEmpty() ? all : null;
        const box = solid?.boundingBox();

        return {
            solid: solid ? meshOf(solid) : null,
            pieces: opaque ? piecesOf(opaque, assembly.colours) : [],
            parts: meshes,
            holes: parts.filter((part) => part.hole).map((part) => part.name),
            ghosts,
            clears,
            box: box
                ? {
                      min: [box.min[0], box.min[1], box.min[2]],
                      max: [box.max[0], box.max[1], box.max[2]],
                  }
                : null,
            volume: solid?.volume() ?? 0,
            area: solid?.surfaceArea() ?? 0,
            triangles: solid?.numTri() ?? 0,
            problems,
        };
    } finally {
        for (const m of made) {
            m.delete();
        }
    }
}

/**
 * Parts put together: each added, or cut as a hole, in order. `within` is
 * the components this is inside, to catch one that holds itself. What is
 * drawn of each part on its own is handed to `drawn`, for the design shown.
 */
async function assemble(
    assembly: Assembly,
    parts: Part[],
    mmPerUnit: number,
    within: string[],
    problems: Problem[],
    drawn?: {
        meshes: Record<string, MeshData>;
        ghosts: Built['ghosts'];
        // The see-through parts, as later holes leave them
        seen: { name: string; shape: Manifold }[];
    },
): Promise<Manifold | null> {
    const { wasm, keep, colours } = assembly;
    const { Manifold } = wasm;
    const past = PAST_MM / mmPerUnit;
    let whole: Manifold | null = null;
    // Parts to add, joined in one go rather than each to all above it: far
    // quicker for a board of many parts. A hole joins them first, to cut
    // all that is above it.
    let adding: Manifold[] = [];
    const joined = () => {
        if (adding.length) {
            whole = keep(Manifold.union(whole ? [whole, ...adding] : adding));
            adding = [];
        }

        return whole;
    };

    for (const part of parts) {
        let shape: Manifold;

        try {
            // A component's own build sets the sides for its units
            wasm.setMinCircularEdgeLength(SIDE_MM / mmPerUnit);
            shape =
                part.shape.kind === 'component'
                    ? await componentOf(
                          assembly,
                          part.shape.ref,
                          part.shape.sized ?? {},
                          part.color,
                          mmPerUnit,
                          within,
                          (message) =>
                              problems.push({
                                  line: part.line,
                                  message: `${part.name}: ${message}`,
                              }),
                      )
                    : await shapeOf(wasm, part.shape, keep, past);
        } catch (error) {
            problems.push({
                line: part.line,
                message: `${part.name}: ${(error as Error).message}`,
            });
            continue;
        }

        // Its faces keep their mark through every join and cut: their
        // colour. A component's carry its own parts' already
        const own =
            part.shape.kind === 'component'
                ? shape
                : keep(marked(assembly, shape, part.color));
        let placed = keep(keep(own.rotate(part.turn)).translate(part.at));

        if (part.wrap) {
            placed = wrapped(placed, keep);
        }

        for (const { count, every, along } of part.repeat) {
            const axis = 'xyz'.indexOf(along);
            const copies = Array.from({ length: count }, (_, i) => {
                const offset: [number, number, number] = [0, 0, 0];
                offset[axis] = (i - (count - 1) / 2) * every;

                return keep(placed.translate(offset));
            });
            placed = keep(Manifold.union(copies));
        }

        for (const along of part.mirror) {
            const normal: [number, number, number] = [0, 0, 0];
            normal['xyz'.indexOf(along)] = 1;
            placed = keep(Manifold.union(placed, keep(placed.mirror(normal))));
        }

        if (drawn) {
            drawn.meshes[part.name] = meshOf(placed);
        }

        if (part.ghost) {
            drawn?.ghosts.push({
                name: part.name,
                pieces: piecesOf(placed, colours),
            });
        } else if (drawn && !part.hole && seenThrough(part.color)) {
            // Kept out of the solid that is drawn, so what it holds shows
            drawn.seen.push({ name: part.name, shape: placed });
        } else if (!part.hole) {
            adding.push(placed);
        } else if (joined() || drawn?.seen.length) {
            // A hole cuts what is above it, see-through parts too
            whole = whole ? keep(Manifold.difference(whole, placed)) : null;

            for (const clear of drawn?.seen ?? []) {
                clear.shape = keep(Manifold.difference(clear.shape, placed));
            }
        } else {
            problems.push({
                line: part.line,
                message: `${part.name}: a hole cuts the parts above it, and there are none`,
            });
        }
    }

    return joined();
}

/**
 * A part bent round the design's upright middle line (x 0, y 0): each point
 * keeps how far out from it it is, and how far across the part it is
 * becomes how far round, at the part's own distance -- so a mark made flat
 * in front of a cylinder lies on its round side. It is cut finer first, for
 * its straight edges to bend.
 */
function wrapped(shape: Manifold, keep: Keep): Manifold {
    const { min, max } = shape.boundingBox();
    const middle = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
    const distance = Math.hypot(middle[0], middle[1]);

    // On the line itself there is no round to lie on
    if (distance < 1e-6) {
        return shape;
    }

    const facing = Math.atan2(middle[1], middle[0]);
    const [outX, outY] = [middle[0] / distance, middle[1] / distance];
    const fine = keep(shape.refineToLength(Math.max(distance * 0.03, 0.02)));

    return keep(
        fine.warp((point) => {
            const out = point[0] * outX + point[1] * outY;
            const across = point[1] * outX - point[0] * outY;
            const round = facing + across / distance;
            point[0] = out * Math.cos(round);
            point[1] = out * Math.sin(round);
        }),
    );
}

/** A shape marked as its own, its faces given `color`. */
function marked(
    { colours }: Assembly,
    shape: Manifold,
    color: string | null,
): Manifold {
    const original = shape.asOriginal();
    colours.set(original.originalID(), color);

    return original;
}

/**
 * Another design, used whole: built once for each time it is saved, then
 * placed from its triangles, measured in this design's units. Its faces of
 * no colour of its own take `color`, then this design's.
 */
async function componentOf(
    assembly: Assembly,
    ref: string,
    /** Its own sizes as set where it is used. */
    sized: Record<string, number>,
    color: string | null,
    mmPerUnit: number,
    within: string[],
    /** What is wrong inside it, though it builds. */
    warn: (message: string) => void,
): Promise<Manifold> {
    const { wasm, keep, colours, components } = assembly;
    const design = components[ref];

    if (!design) {
        throw new Error(`there is no design ${ref} you can see`);
    }

    if (within.includes(ref)) {
        throw new Error(`"${design.title}" is inside itself`);
    }

    if (within.length >= DEEPEST) {
        throw new Error(`designs are inside designs ${DEEPEST} deep at most`);
    }

    // Each size it is used at is built once
    const key = `${versionOf(ref, design)}${JSON.stringify(sized)}`;
    let making = madeComponents.get(key);

    if (!making) {
        making = makeComponent(assembly, ref, [...within, ref], sized);
        madeComponents.set(key, making);
        making.catch(() => madeComponents.delete(key));
    }

    const component = await making;
    const wrong = component.problems[0];
    const said =
        wrong && `"${design.title}" line ${wrong.line}: ${wrong.message}`;

    if (!component.mesh) {
        throw new Error(said || `"${design.title}" comes to nothing`);
    }

    if (said) {
        warn(said);
    }

    // Fresh marks for this placing, so each place it is used keeps the
    // colour it is given
    const first = wasm.Manifold.reserveIDs(component.colours.length);
    component.colours.forEach((own, i) => colours.set(first + i, own ?? color));
    const runs = component.mesh.runOriginalID ?? new Uint32Array();
    const mesh = new wasm.Mesh({
        ...component.mesh,
        runOriginalID: runs.map((i) => first + i),
    });
    const solid = keep(new wasm.Manifold(mesh));
    const scale = component.mm / mmPerUnit;

    return scale === 1 ? solid : keep(solid.scale(scale));
}

async function makeComponent(
    assembly: Assembly,
    ref: string,
    within: string[],
    sized: Record<string, number> = {},
): Promise<MadeComponent> {
    const read = parseDesign(assembly.components[ref].source);
    const worked = evaluateDesign(read, sized);
    const mm = UNITS[read.settings.units];
    const problems = [...worked.problems];
    // A size set that it doesn't have: said, so a slip doesn't pass unseen
    const itsSizes = new Set(read.sizes.map((size) => size.name));

    for (const name of Object.keys(sized)) {
        if (!itsSizes.has(name)) {
            problems.push({
                line: 1,
                message: `it has no size called ${name}; its sizes are ${[...itsSizes].join(', ') || 'none'}`,
            });
        }
    }
    // Its own colours, kept apart from the design it is used in
    const own: Assembly = { ...assembly, colours: new Map() };
    const solid = await assemble(own, worked.parts, mm, within, problems);

    if (!solid || solid.isEmpty()) {
        return { mesh: null, colours: [], mm, problems };
    }

    // Each mark its run of faces carries becomes a place in its colours,
    // the faces of no colour taking the design's own
    const mesh = solid.getMesh();
    const marks: number[] = [];
    const runOriginalID = mesh.runOriginalID.map((id) => {
        const at = marks.indexOf(id);

        return at >= 0 ? at : marks.push(id) - 1;
    });

    return {
        mesh: {
            numProp: mesh.numProp,
            vertProperties: mesh.vertProperties,
            triVerts: mesh.triVerts,
            mergeFromVert: mesh.mergeFromVert,
            mergeToVert: mesh.mergeToVert,
            runIndex: mesh.runIndex,
            runOriginalID,
        },
        colours: marks.map(
            (id) => own.colours.get(id) ?? read.settings.color ?? null,
        ),
        mm,
        problems: problems.sort((a, b) => a.line - b.line),
    };
}

/** One part's shape, the middle of its base on 0, 0, 0. */
async function shapeOf(
    wasm: ManifoldToplevel,
    shape: Shape,
    keep: Keep,
    /** How far a hole reaches past what it cuts, in the design's units. */
    past: number,
): Promise<Manifold> {
    const { Manifold, CrossSection } = wasm;

    switch (shape.kind) {
        case 'box': {
            const { width: w, depth: d, height: h } = shape;
            const r = Math.min(shape.round, w / 2 - 0.01, d / 2 - 0.01);

            if (r <= 0) {
                return keep(Manifold.cube([w, d, h], false)).translate([
                    -w / 2,
                    -d / 2,
                    0,
                ]);
            }

            // Its upright edges rounded: the hull of a post at each corner
            const corners = [-1, 1].flatMap((sx) =>
                [-1, 1].map((sy) =>
                    keep(
                        keep(Manifold.cylinder(h, r)).translate([
                            sx * (w / 2 - r),
                            sy * (d / 2 - r),
                            0,
                        ]),
                    ),
                ),
            );

            return Manifold.hull(corners);
        }
        case 'cylinder': {
            const body = keep(
                Manifold.cylinder(
                    shape.height,
                    shape.diameter / 2,
                    shape.diameter / 2,
                    shape.sides,
                ),
            );

            if (shape.hole <= 0) {
                return body;
            }

            if (shape.hole >= shape.diameter) {
                throw new Error('its hole is as wide as it is');
            }

            const bore = keep(
                keep(
                    Manifold.cylinder(
                        shape.height + 2 * past,
                        shape.hole / 2,
                        shape.hole / 2,
                        shape.sides,
                    ),
                ).translate([0, 0, -past]),
            );

            return Manifold.difference(body, bore);
        }
        case 'cone':
            return Manifold.cylinder(
                shape.height,
                shape.bottom / 2,
                Math.max(0, shape.top / 2),
                shape.sides,
            );
        case 'sphere':
            return keep(Manifold.sphere(shape.diameter / 2)).translate([
                0,
                0,
                shape.diameter / 2,
            ]);
        case 'prism': {
            const outline = keep(
                CrossSection.ofPolygons([shape.points], 'EvenOdd'),
            );

            if (outline.isEmpty()) {
                throw new Error('its corners make no shape');
            }

            return Manifold.extrude(outline, shape.height);
        }
        case 'revolve': {
            // Seen from the side: how far out, how high; spun round the
            // middle into a smooth turned shape -- a resistor's body, a knob
            const outline = keep(
                CrossSection.ofPolygons(
                    [shape.points.map(([out, up]) => [Math.max(0, out), up])],
                    'EvenOdd',
                ),
            );

            if (outline.isEmpty()) {
                throw new Error('its points make no outline to spin');
            }

            return Manifold.revolve(outline, shape.sides || undefined);
        }
        case 'tube':
        case 'coil': {
            // A straight wire bent along its curve (engine/sweep)
            const radius = shape.thick / 2;
            const along = sweep(
                shape.kind === 'tube'
                    ? through(shape.points)
                    : helix(
                          (shape.diameter - shape.thick) / 2,
                          (shape.top - shape.thick) / 2,
                          radius,
                          shape.height - radius,
                          shape.turns,
                      ),
            );

            if (along.sharpest * radius > 1) {
                throw new Error(
                    'it bends round tighter than it is thick: give its turns more room',
                );
            }

            // Slices close enough that each turns 4° at most where it bends most
            const slices = Math.min(
                4000,
                Math.max(
                    1,
                    Math.ceil(
                        (along.length * along.sharpest) / ((4 * Math.PI) / 180),
                    ),
                ),
            );
            const round = keep(
                CrossSection.circle(
                    radius,
                    shape.sides ||
                        // Enough that the preview draws no edge along it (25°)
                        Math.max(16, wasm.getCircularSegments(radius)),
                ),
            );

            return keep(Manifold.extrude(round, along.length, slices)).warp(
                (point) => {
                    const [x, y, z] = along.place(point[0], point[1], point[2]);
                    point[0] = x;
                    point[1] = y;
                    point[2] = z;
                },
            );
        }
        case 'text': {
            const outlines = await textOutlines(shape.text, shape.size);

            if (outlines.length === 0) {
                throw new Error('the font has none of its letters');
            }

            const outline = keep(CrossSection.ofPolygons(outlines, 'EvenOdd'));

            return Manifold.extrude(outline, shape.depth);
        }
        case 'component':
            throw new Error('a component is built from its design');
    }
}

/** The solid split by colour: each run of faces goes with its part's. */
function piecesOf(
    solid: Manifold,
    colours: Map<number, string | null>,
): { color: string | null; mesh: MeshData }[] {
    const mesh = solid.getMesh();
    const { positions } = meshOf(solid, mesh);
    const byColour = new Map<string | null, number[]>();

    for (let run = 0; run < mesh.runOriginalID.length; run++) {
        const colour = colours.get(mesh.runOriginalID[run]) ?? null;
        const into = byColour.get(colour) ?? [];
        byColour.set(colour, into);

        for (let i = mesh.runIndex[run]; i < mesh.runIndex[run + 1]; i++) {
            into.push(mesh.triVerts[i]);
        }
    }

    return [...byColour].map(([color, index]) => ({
        color,
        mesh: { positions, index: new Uint32Array(index) },
    }));
}

function meshOf(
    solid: Manifold,
    given?: ReturnType<Manifold['getMesh']>,
): MeshData {
    const mesh = given ?? solid.getMesh();
    const count = mesh.vertProperties.length / mesh.numProp;
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
        positions[i * 3] = mesh.vertProperties[i * mesh.numProp];
        positions[i * 3 + 1] = mesh.vertProperties[i * mesh.numProp + 1];
        positions[i * 3 + 2] = mesh.vertProperties[i * mesh.numProp + 2];
    }

    return { positions, index: new Uint32Array(mesh.triVerts) };
}
