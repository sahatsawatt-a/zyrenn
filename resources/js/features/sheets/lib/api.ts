import type { Book, Edit, SheetRows } from './types';
import { socketHeaders } from '@/lib/live';
import { owned } from '@/lib/projects';
import { xsrfToken } from '@/lib/utils';
import * as sheetRoutes from '@/routes/drive/files/sheet';
import { store } from '@/routes/sheets';
import { store as projectStore } from '@/routes/projects/sheets';
import type { DriveFile } from '@/lib/drive';

const headers = () => ({
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': xsrfToken(),
});

async function said(response: Response, otherwise: string): Promise<never> {
    const body = (await response.json().catch(() => null)) as {
        message?: string;
    } | null;

    throw new Error(
        response.status === 403
            ? 'You can’t change this spreadsheet.'
            : (body?.message ?? otherwise),
    );
}

/** Its sheets, without their cells, and what may be done with it. */
export async function bookOf(ref: string): Promise<Book> {
    const response = await fetch(sheetRoutes.show.url(ref), {
        headers: headers(),
    });

    return response.ok
        ? response.json()
        : said(response, 'Couldn’t read the spreadsheet.');
}

/** Rows `from`..`to` of one sheet, by its number. */
export async function rowsOf(
    ref: string,
    sheet: number,
    from: number,
    to: number,
): Promise<{ version: string; sheet: SheetRows }> {
    const response = await fetch(
        sheetRoutes.rows.url({ file: ref, sheet }, { query: { from, to } }),
        { headers: headers() },
    );

    if (!response.ok) return said(response, 'Couldn’t read that sheet.');

    const got = (await response.json()) as {
        version: string;
        sheet: SheetRows;
    };

    // The rows carry the version they were read from: their pictures are that version's
    return {
        version: got.version,
        sheet: { ...got.sheet, version: got.version },
    };
}

/** Edits made, in order; the book as it is after. */
export async function editSheet(ref: string, ops: Edit[]): Promise<Book> {
    const response = await fetch(sheetRoutes.update.url(ref), {
        method: 'POST',
        // The others are told of it; this page, which shows it already, isn't
        headers: {
            ...headers(),
            ...socketHeaders(),
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ops }),
    });

    return response.ok
        ? response.json()
        : said(response, 'Couldn’t save the change.');
}

/**
 * A picture on a sheet, as the file's version has it: its name is only its
 * place on the sheet ("1-0.png"), so the version keeps a browser from
 * showing the picture an earlier version had in that place.
 */
export const sheetPicture = (ref: string, name: string, version: string) =>
    sheetRoutes.picture.url({ file: ref, name }, { query: { v: version } });

/** A new, empty spreadsheet in the Drive of wherever the page is. */
export async function newSpreadsheet(
    name: string,
    folder: string | null,
): Promise<DriveFile> {
    const response = await fetch(owned(store, projectStore).url(), {
        method: 'POST',
        headers: { ...headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, folder }),
    });

    return response.ok
        ? (await response.json()).file
        : said(response, 'Couldn’t make the spreadsheet.');
}
