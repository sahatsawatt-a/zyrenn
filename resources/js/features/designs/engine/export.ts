// A built design as a file for a slicer: STL, which every slicer reads, or
// 3MF, which also says its units (millimetres) and is smaller to keep.
import { zip } from '@/lib/zip';
import type { MeshData } from './build';

export type ExportFormat = 'stl' | '3mf';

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

/** A 3MF: a zip of the model as XML, in millimetres, and the two files that say what it is. */
export async function to3mf(
    mesh: MeshData,
    title = 'Zyrenn design',
): Promise<Blob> {
    const { positions: p, index } = mesh;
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

    const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${escape(title)}</metadata>
<metadata name="Application">Zyrenn</metadata>
<resources><object id="1" type="model"><mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh></object></resources>
<build><item objectid="1"/></build>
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
    const name = `${title.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'design'}.${format}`;
    const blob =
        format === 'stl' ? toStl(mesh, title) : await to3mf(mesh, title);

    return new File([blob], name, { type: blob.type });
}
