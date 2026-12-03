// Words shown in several notes at once (App\Support\Note\SyncedBlocks): a
// note holds only which synced block it shows, and the block's own words are
// a small document of their own, edited wherever it is shown. Here is what
// the note's page asks of the server about them, and what it does to the note
// that holds one.
import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Fragment, Slice } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';
import type { InjectionKey } from 'vue';
import { knowPictures } from '@/features/notes/lib/notePictures';
import type { PictureSizes } from '@/features/notes/lib/notePictures';
import type { LinkingNote } from '@/features/notes/lib/pageLinks';
import { linksNote } from '@/features/notes/lib/pageLinks';
import { xsrfToken } from '@/lib/utils';
import { index, store } from '@/routes/notes/synced-blocks';
import { destroy, show, unsync } from '@/routes/synced-blocks';

export const SYNCED = 'synced';

/** Fired on a synced block's element: the caret comes in, at its start or end. */
export const SYNCED_ENTER_EVENT = 'synced:enter';

/** The synced blocks the one being drawn is in, so one that holds itself ends. */
export const SYNCED_INSIDE: InjectionKey<string[]> = Symbol('syncedInside');

export interface Synced {
    ref: string;
    name: string;
    content: JSONContent | null;
    // How large its pictures are (PictureSizes)
    pictures?: PictureSizes;
    updated_at: string;
    can_edit: boolean;
    can_unsync_all: boolean;
    // Whose it is, when not the note's own
    from: string | null;
    // The notes it is in, and how many more the reader may not see
    used_in: { notes: LinkingNote[]; more: number };
}

/** One to choose, from /synced. */
export interface SyncedChoice {
    ref: string;
    name: string;
    snippet: string;
    notes: number;
}

/** What the server answered instead of what was asked: 404, 403... */
export class SyncedProblem extends Error {
    constructor(
        public readonly status: number,
        message: string,
    ) {
        super(message);
    }
}

async function ask<Answer>(
    url: string,
    method: 'GET' | 'POST' | 'DELETE' = 'GET',
    body?: unknown,
): Promise<Answer> {
    const headers = {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
    };
    const changes: RequestInit = {
        method,
        headers: {
            ...headers,
            'Content-Type': 'application/json',
            'X-XSRF-TOKEN': xsrfToken(),
        },
        body: JSON.stringify(body ?? {}),
    };
    const response = await fetch(url, method === 'GET' ? { headers } : changes);
    const answer = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new SyncedProblem(
            response.status,
            answer.message || 'That didn’t work. Try again.',
        );
    }

    return answer as Answer;
}

// What each last said, so one just made, or put in a second time, is drawn
// at once while it is asked for again
const known = new Map<string, Synced>();

export const knownSynced = (ref: string): Synced | null =>
    known.get(ref) ?? null;

const keep = (synced: Synced): Synced => {
    known.set(synced.ref, synced);
    knowPictures(synced.pictures);

    return synced;
};

export const loadSynced = async (ref: string): Promise<Synced> =>
    keep(
        await ask<Synced>(
            show.url(ref, {
                query: linksNote.value ? { in: linksNote.value } : {},
            }),
        ),
    );

/** A new one, of these blocks (none: an empty one), for the note on the page. */
export const makeSynced = async (content: JSONContent[]): Promise<Synced> =>
    keep(
        await ask<Synced>(store.url(linksNote.value ?? ''), 'POST', {
            content,
        }),
    );

export const findSynced = async (words: string): Promise<SyncedChoice[]> =>
    (
        await ask<{ blocks: SyncedChoice[] }>(
            index.url(linksNote.value ?? '', { query: { q: words } }),
        )
    ).blocks;

export const deleteSynced = (ref: string): Promise<unknown> =>
    ask(destroy.url(ref), 'DELETE');

/** Unsynced in every note it is in, each keeping its words. */
export const unsyncEverywhere = (ref: string): Promise<unknown> =>
    ask(unsync.url(ref), 'POST');

// ---- handed to the app ----

// The blocks open on the page: what was typed in them is kept before the app
// is asked to read the note, to print it say
const open = new Set<() => Promise<unknown>>();

export function onFlushSynced(flush: () => Promise<unknown>): () => void {
    open.add(flush);

    return () => open.delete(flush);
}

export const flushSynced = async (): Promise<void> => {
    await Promise.all([...open].map((flush) => flush()));
};

// What each block shown says, for the note's words: copied as text, counted
const words = new Map<string, string>();

export const setSyncedWords = (ref: string, text: string) =>
    words.set(ref, text);

export const syncedWords = (ref: string): string => words.get(ref) ?? '';

// ---- the note that holds one ----

export interface Run {
    from: number;
    to: number;
    count: number;
}

/**
 * The top-level blocks one synced block is made of: those the selection runs
 * across, when the block asked about is among them, else it alone. Null for a
 * synced block alone, which is one already.
 */
export function runToSync(state: EditorState, pos: number): Run | null {
    const block = state.doc.nodeAt(pos);

    if (!block) {
        return null;
    }

    let run: Run = { from: pos, to: pos + block.nodeSize, count: 1 };
    const { empty, from, to } = state.selection;

    if (!empty && from < run.to && to > run.from) {
        let count = 0;
        let start = run.from;
        let end = run.to;

        state.doc.forEach((node, at) => {
            if (at < to && at + node.nodeSize > from) {
                start = Math.min(start, at);
                end = Math.max(end, at + node.nodeSize);
                count++;
            }
        });
        run = { from: start, to: end, count: Math.max(count, 1) };
    }

    return run.count === 1 && block.type.name === SYNCED ? null : run;
}

/**
 * Those blocks made a synced block, shown in their place. Others may be
 * typing above them meanwhile, so they are followed; typed in themselves,
 * they are left as they are.
 */
export async function syncRun(editor: Editor, run: Run): Promise<Synced> {
    const at = { from: run.from, to: run.to };
    const follow = ({
        transaction,
    }: {
        transaction: {
            mapping: { map: (pos: number, side?: number) => number };
        };
    }) => {
        at.from = transaction.mapping.map(at.from, 1);
        at.to = transaction.mapping.map(at.to, -1);
    };
    const said = () =>
        JSON.stringify(
            at.to > at.from
                ? editor.state.doc.slice(at.from, at.to).content.toJSON()
                : [],
        );
    const before = said();

    editor.on('transaction', follow);

    try {
        const synced = await makeSynced(JSON.parse(before) as JSONContent[]);

        if (editor.isDestroyed || said() !== before) {
            void deleteSynced(synced.ref).catch(() => undefined);

            throw new Error('Someone was typing there. Try again.');
        }

        editor.view.dispatch(
            editor.state.tr.replaceWith(
                at.from,
                at.to,
                editor.schema.nodes[SYNCED].create({ ref: synced.ref }),
            ),
        );

        return synced;
    } finally {
        editor.off('transaction', follow);
    }
}

/** A synced block's words put in the note in its place, as the note's own. */
export function unsyncHere(
    editor: Editor,
    pos: number,
    content: JSONContent[],
): void {
    const node = editor.state.doc.nodeAt(pos);

    if (node?.type.name !== SYNCED) {
        return;
    }

    const blocks = content.map((block) => editor.schema.nodeFromJSON(block));

    editor.view.dispatch(
        editor.state.tr.replaceWith(
            pos,
            pos + node.nodeSize,
            blocks.length ? blocks : editor.schema.nodes.paragraph.create(),
        ),
    );
    editor.view.focus();
}

/**
 * The block on the clipboard, to paste in another note: still the same one.
 * Written to the copy itself, which works on an address without https too.
 */
export function copySynced(editor: Editor, node: ProseMirrorNode): boolean {
    const { dom, text } = editor.view.serializeForClipboard(
        new Slice(Fragment.from(node), 0, 0),
    );
    const write = (event: ClipboardEvent) => {
        event.clipboardData?.setData('text/html', dom.innerHTML);
        event.clipboardData?.setData('text/plain', text);
        event.preventDefault();
        event.stopImmediatePropagation();
    };

    document.addEventListener('copy', write, { capture: true, once: true });

    try {
        return document.execCommand('copy');
    } finally {
        document.removeEventListener('copy', write, { capture: true });
    }
}
