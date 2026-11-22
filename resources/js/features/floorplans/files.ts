// A plan in another program's file, read into a plan's settings and pieces
// (#140): IFC, the building industry's own format (an .ifc from Revit,
// ArchiCAD, Bonsai or this app), and Sweet Home 3D's .sh3d (or the Home.xml
// inside one). What can't be read is said in words.
import type { PlanItem, PlanSettings } from './model';

export type ReadPlan = {
    title: string;
    settings: Partial<PlanSettings>;
    items: PlanItem[];
};

const titleOf = (file: File) => file.name.replace(/\.[^.]+$/, '') || 'House';

export async function readPlanFile(file: File): Promise<ReadPlan> {
    const name = file.name.toLowerCase();

    if (file.size > 60 * 1024 * 1024) {
        throw new Error('That file is over 60 MB: too big to read here.');
    }

    if (name.endsWith('.ifc')) {
        const { importIfc } = await import('./exchange/ifcRead');
        const read = importIfc(await file.text());

        if (!read.items.some((item) => item.kind === 'wall')) {
            throw new Error('No walls were found in that IFC file.');
        }

        return {
            title: titleOf(file),
            settings: read.settings,
            items: read.items,
        };
    }

    if (name.endsWith('.sh3d') || name.endsWith('.xml')) {
        const { importSh3d } = await import('./exchange/sh3d');
        const read = await importSh3d(
            name.endsWith('.xml')
                ? await file.text()
                : new Uint8Array(await file.arrayBuffer()),
        );

        if (!read.items.some((item) => item.kind === 'wall')) {
            throw new Error('No walls were found in that Sweet Home 3D file.');
        }

        return {
            title: titleOf(file),
            settings: read.settings,
            items: read.items,
        };
    }

    throw new Error('Bring in an .ifc or a Sweet Home 3D .sh3d file.');
}
