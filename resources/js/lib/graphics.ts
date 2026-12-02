// The design editor's calls (Graphic\GraphicController, BrandKitController):
// a graphic made, saved a moment after each change -- refused for an older
// copy with what is there now -- and a space's brand kit.
import type { Page } from '@/lib/graphic/designs';
import { socketHeaders } from '@/lib/live';
import { owned } from '@/lib/projects';
import { xsrfToken } from '@/lib/utils';
import * as brandKit from '@/routes/brand-kit';
import * as graphics from '@/routes/graphics';
import * as projectBrandKit from '@/routes/projects/brand-kit';
import * as projectGraphics from '@/routes/projects/graphics';

export interface Graphic {
    ref_id: string;
    name: string;
    width: number;
    height: number;
    pages: Page[];
    revision: number;
    updated_at: string | null;
    /** It has a picture of its first page for its list. */
    previewed?: boolean;
}

/** A graphic as its list shows it. */
export interface GraphicCard {
    ref_id: string;
    name: string;
    width: number;
    height: number;
    pages: number;
    preview: string | null;
    revision: number;
    updated_at: string | null;
}

export interface Brand {
    colours: string[];
    fonts: string[];
    logos: { src: string; name: string }[];
}

/** Refused: someone else saved first. What is there now. */
export class StaleGraphic extends Error {
    constructor(
        message: string,
        public current: Graphic & { edited_by?: string | null },
    ) {
        super(message);
    }
}

const headers = () => ({
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': xsrfToken(),
    ...socketHeaders(),
});

const failed = async (response: Response) => {
    const reason = await response.json().catch(() => null);
    const first = reason?.errors
        ? (Object.values(reason.errors)[0] as string[] | undefined)?.[0]
        : null;

    return new Error(
        first ?? reason?.message ?? `It wasn’t saved (${response.status}).`,
    );
};

/** A new graphic in the space the page is in: blank, or with the pages given. */
export async function makeGraphic(made: {
    name: string;
    width: number;
    height: number;
    pages?: Page[];
}): Promise<{ graphic: GraphicCard; url: string }> {
    const response = await fetch(
        owned(graphics.store, projectGraphics.store).url(),
        {
            method: 'POST',
            headers: headers(),
            body: JSON.stringify(made),
        },
    );

    if (!response.ok) {
        throw await failed(response);
    }

    return response.json();
}

export async function saveGraphic(
    ref: string,
    changes: {
        name: string;
        pages: Page[];
        revision: number;
        preview?: string | null;
    },
    keepalive = false,
): Promise<{ revision: number; updated_at: string }> {
    const response = await fetch(graphics.update.url(ref), {
        method: 'PATCH',
        headers: headers(),
        body: JSON.stringify(changes),
        keepalive,
    });

    if (response.status === 409) {
        const answer = await response.json();
        throw new StaleGraphic(answer.message, answer.graphic);
    }

    if (!response.ok) {
        throw await failed(response);
    }

    return response.json();
}

/** Only the picture of its first page, for its list: no new revision. */
export async function saveGraphicPreview(
    ref: string,
    preview: string,
): Promise<void> {
    const response = await fetch(graphics.update.url(ref), {
        method: 'PATCH',
        headers: headers(),
        body: JSON.stringify({ preview }),
    });

    if (!response.ok) {
        throw await failed(response);
    }
}

export async function deleteGraphic(ref: string): Promise<void> {
    const response = await fetch(graphics.destroy.url(ref), {
        method: 'DELETE',
        headers: headers(),
    });

    if (!response.ok) {
        throw await failed(response);
    }
}

/** The space's brand kit, set anew: the project's when it is a project's graphic. */
export async function saveBrand(
    brand: Brand,
    project: string | null,
): Promise<Brand> {
    const response = await fetch(
        project ? projectBrandKit.update.url(project) : brandKit.update.url(),
        { method: 'PUT', headers: headers(), body: JSON.stringify(brand) },
    );

    if (!response.ok) {
        throw await failed(response);
    }

    return (await response.json()).brand;
}
