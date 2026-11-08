// A built design as a file: for a slicer STL, which every slicer reads, or 3MF,
// which also says its units (millimetres) and is smaller to keep; for other 3D
// tools OBJ, in millimetres, or GLB, which a renderer, game or viewer reads, in
// the metres and Y-up that format is defined in.
import { zip } from '@/lib/zip';
import type { MeshData } from './build';

export type ExportFormat = 'stl' | '3mf' | 'obj' | 'glb';

/** A binary STL: its header, then each triangle with its normal. */
export function toStl(mesh: MeshData, title = 'Zyrenn design'): Blob {
    const { positions: p, index } = mesh;
    const triangles = index.length / 3;
    const bytes = new DataView(new ArrayBuffer(84 + triangles * 50));
    const header = new TextEncoder().encode(title.slice(0, 79));
    new Uint8Array(bytes.buffer).set(header);
    bytes.setUint32(80, triangles, true);

    for (let t = 0; t < triangles; t++) {
        const [a, b, c] = [
            index[t * 3] * 3,
            index[t * 3 + 1] * 3,
            index[t * 3 + 2] * 3,
        ];
        const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
        const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
        const n = [
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0],
        ];
        const length = Math.hypot(n[0], n[1], n[2]) || 1;
        const at = 84 + t * 50;

        [
            ...n.map((value) => value / length),
            p[a],
            p[a + 1],
            p[a + 2],
            p[b],
            p[b + 1],
            p[b + 2],
            p[c],
            p[c + 1],
            p[c + 2],
        ].forEach((value, i) => bytes.setFloat32(at + i * 4, value, true));
    }

    return new Blob([bytes.buffer], { type: 'model/stl' });
}

const escape = (text: string) =>
    text.replace(
        /[<>&"]/g,
        (c) =>
            ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c] ?? c,
    );

/** A 3MF's points and triangles, as the XML inside an object's mesh. */
function meshXml({ positions: p, index }: MeshData): string {
    const vertices: string[] = [];
    const triangles: string[] = [];
    const n = (value: number) => String(Math.round(value * 1e4) / 1e4);

    for (let i = 0; i < p.length; i += 3) {
        vertices.push(
            `<vertex x="${n(p[i])}" y="${n(p[i + 1])}" z="${n(p[i + 2])}"/>`,
        );
    }

    for (let i = 0; i < index.length; i += 3) {
        triangles.push(
            `<triangle v1="${index[i]}" v2="${index[i + 1]}" v3="${index[i + 2]}"/>`,
        );
    }

    return `<mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh>`;
}

/** A 3MF of objects, each `<object>` with its `<item>` to build: zipped with the two files that say what it is. */
async function package3mf(
    title: string,
    resources: string,
    build: string,
): Promise<Blob> {
    const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${escape(title)}</metadata>
<metadata name="Application">Zyrenn</metadata>
<resources>${resources}</resources>
<build>${build}</build>
</model>`;
    const types = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
    const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;

    const text = (body: string) => new Blob([body], { type: 'text/xml' });
    const file = await zip([
        { name: '[Content_Types].xml', data: text(types) },
        { name: '_rels/.rels', data: text(rels) },
        { name: '3D/3dmodel.model', data: text(model) },
    ]);

    return new Blob([file], { type: 'model/3mf' });
}

/** A 3MF: a zip of the model as XML, in millimetres, and the two files that say what it is. */
export async function to3mf(
    mesh: MeshData,
    title = 'Zyrenn design',
): Promise<Blob> {
    return package3mf(
        title,
        `<object id="1" type="model">${meshXml(mesh)}</object>`,
        '<item objectid="1"/>',
    );
}

/** An OBJ: text, its points then its triangles, counted from 1. */
export function toObj(mesh: MeshData, title = 'Zyrenn design'): Blob {
    const { positions: p, index } = mesh;
    const n = (value: number) => String(Math.round(value * 1e4) / 1e4);
    const lines = [
        `# ${title.replace(/\s+/g, ' ')}`,
        '# millimetres',
        'o design',
    ];

    for (let i = 0; i < p.length; i += 3) {
        lines.push(`v ${n(p[i])} ${n(p[i + 1])} ${n(p[i + 2])}`);
    }

    for (let i = 0; i < index.length; i += 3) {
        lines.push(`f ${index[i] + 1} ${index[i + 1] + 1} ${index[i + 2] + 1}`);
    }

    return new Blob([`${lines.join('\n')}\n`], { type: 'model/obj' });
}

/**
 * A GLB: one binary glTF. glTF is in metres with Y up, and a design is in
 * millimetres with Z up, so its points are turned and scaled on the way out.
 */
export function toGlb(mesh: MeshData, title = 'Zyrenn design'): Blob {
    const { positions: p, index } = mesh;
    const points = new Float32Array(p.length);

    for (let i = 0; i < p.length; i += 3) {
        points[i] = p[i] / 1000;
        points[i + 1] = p[i + 2] / 1000;
        points[i + 2] = -p[i + 1] / 1000;
    }

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];

    points.forEach((value, at) => {
        min[at % 3] = Math.min(min[at % 3], value);
        max[at % 3] = Math.max(max[at % 3], value);
    });

    const json = new TextEncoder().encode(
        JSON.stringify({
            asset: { version: '2.0', generator: 'Zyrenn' },
            scene: 0,
            scenes: [{ nodes: [0] }],
            nodes: [{ mesh: 0, name: title }],
            meshes: [
                {
                    name: title,
                    primitives: [
                        {
                            attributes: { POSITION: 0 },
                            indices: 1,
                            material: 0,
                        },
                    ],
                },
            ],
            materials: [
                {
                    pbrMetallicRoughness: {
                        baseColorFactor: [0.65, 0.68, 0.75, 1],
                        metallicFactor: 0,
                        roughnessFactor: 0.7,
                    },
                },
            ],
            buffers: [{ byteLength: points.byteLength + index.byteLength }],
            bufferViews: [
                {
                    buffer: 0,
                    byteOffset: 0,
                    byteLength: points.byteLength,
                    target: 34962,
                },
                {
                    buffer: 0,
                    byteOffset: points.byteLength,
                    byteLength: index.byteLength,
                    target: 34963,
                },
            ],
            accessors: [
                {
                    bufferView: 0,
                    componentType: 5126,
                    count: points.length / 3,
                    type: 'VEC3',
                    min,
                    max,
                },
                {
                    bufferView: 1,
                    componentType: 5125,
                    count: index.length,
                    type: 'SCALAR',
                },
            ],
        }),
    );
    // Each chunk ends on four bytes: the JSON padded with spaces
    const pad = (4 - (json.length % 4)) % 4;
    const jsonLength = json.length + pad;
    const binLength = points.byteLength + index.byteLength;
    const total = 12 + 8 + jsonLength + 8 + binLength;
    const header = new DataView(new ArrayBuffer(20));

    header.setUint32(0, 0x46546c67, true); // "glTF"
    header.setUint32(4, 2, true);
    header.setUint32(8, total, true);
    header.setUint32(12, jsonLength, true);
    header.setUint32(16, 0x4e4f534a, true); // "JSON"

    const binHeader = new DataView(new ArrayBuffer(8));

    binHeader.setUint32(0, binLength, true);
    binHeader.setUint32(4, 0x004e4942, true); // "BIN"

    return new Blob(
        [
            header.buffer,
            json,
            new TextEncoder().encode(' '.repeat(pad)),
            binHeader.buffer,
            points,
            new Uint32Array(index),
        ],
        { type: 'model/gltf-binary' },
    );
}

/** A title as a file's name: what a file name can't hold made dashes. */
const fileName = (title: string) =>
    title.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'design';

/** The design as a file named after it, in millimetres whatever it was made in. */
export async function exportDesign(
    built: MeshData,
    title: string,
    format: ExportFormat,
    mmPerUnit = 1,
): Promise<File> {
    const mesh =
        mmPerUnit === 1
            ? built
            : {
                  index: built.index,
                  positions: built.positions.map((value) => value * mmPerUnit),
              };
    const name = `${fileName(title)}.${format}`;
    const blob =
        format === 'stl'
            ? toStl(mesh, title)
            : format === 'obj'
              ? toObj(mesh, title)
              : format === 'glb'
                ? toGlb(mesh, title)
                : await to3mf(mesh, title);

    return new File([blob], name, { type: blob.type });
}

/** Parts, each a mesh in millimetres with its name. */
export type NamedMesh = { name: string; mesh: MeshData };

/**
 * Parts as one 3MF (#157), each its own object by its name -- a slicer lists
 * them so -- set side by side along x, 5 mm apart, as they lie.
 */
export async function partsTo3mf(
    parts: NamedMesh[],
    title: string,
): Promise<File> {
    let x = 0;
    const objects: string[] = [];
    const items: string[] = [];

    parts.forEach(({ name, mesh }, i) => {
        let [low, high] = [Infinity, -Infinity];

        for (const v of mesh.index) {
            low = Math.min(low, mesh.positions[v * 3]);
            high = Math.max(high, mesh.positions[v * 3]);
        }

        const by = low === Infinity ? x : x - low;
        objects.push(
            `<object id="${i + 1}" type="model" name="${escape(name)}">${meshXml(mesh)}</object>`,
        );
        items.push(
            `<item objectid="${i + 1}" transform="1 0 0 0 1 0 0 0 1 ${Math.round(by * 1e4) / 1e4} 0 0"/>`,
        );
        x = by + (low === Infinity ? 0 : high) + 5;
    });

    const blob = await package3mf(title, objects.join(''), items.join(''));

    return new File([blob], `${fileName(title)}.3mf`, { type: blob.type });
}

/** Parts as a zip of STLs, one for each by its name (#157). */
export async function partsZip(
    parts: NamedMesh[],
    title: string,
): Promise<File> {
    const taken = new Set<string>();
    const entries = parts.map(({ name, mesh }) => {
        let file = `${fileName(name)}.stl`;

        for (let n = 2; taken.has(file); n++) {
            file = `${fileName(name)} ${n}.stl`;
        }

        taken.add(file);

        return { name: file, data: toStl(mesh, name) };
    });

    return new File([await zip(entries)], `${fileName(title)}.zip`, {
        type: 'application/zip',
    });
}
