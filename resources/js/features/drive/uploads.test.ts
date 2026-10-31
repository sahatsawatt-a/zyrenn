import { beforeEach, describe, expect, it, vi } from 'vitest';

// Each upload waits until the test says how it ends
const pending = new Map<
    string,
    { land: () => void; fail: (why: string) => void }
>();

// What the folder holds already, as the server would say
let already: { ref_id: string; name: string; size: number }[] = [];
const sentWith = new Map<string, unknown>();

vi.mock('vue-sonner', () => ({ toast: { info: vi.fn() } }));

vi.mock('@/lib/drive', () => {
    class UploadStopped extends Error {}

    return {
        UploadStopped,
        sameInDrive: async () => already,
        uploadToDrive: (
            file: File,
            onProgress: (fraction: number) => void,
            where: {
                request?: (request: { abort: () => void }) => void;
                onSame?: string | null;
            },
        ) =>
            new Promise((resolve, reject) => {
                sentWith.set(file.name, where.onSame ?? null);
                where.request?.({
                    abort: () => reject(new UploadStopped()),
                });
                onProgress(0.5);
                pending.set(file.name, {
                    land: () => resolve({ ref_id: file.name }),
                    fail: (why) => reject(new Error(why)),
                });
            }),
    };
});

const {
    AT_ONCE,
    cancelUpload,
    clearUploads,
    onUploaded,
    queueUploads,
    retryUpload,
    sameAsk,
    uploads,
    uploadsLeft,
} = await import('./uploads');

const files = (...names: string[]) =>
    names.map((name) => new File(['x'.repeat(10)], name));
const to = { url: '/drive/files', folder: null, where: 'Drive' };
const states = () =>
    uploads.value.map((upload) => `${upload.file.name}:${upload.state}`);
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('the Drive upload queue', () => {
    beforeEach(async () => {
        while (uploads.value.length) {
            cancelUpload(uploads.value[0].id);
        }

        pending.clear();
        sentWith.clear();
        already = [];
        await settle();
    });

    it(`sends ${AT_ONCE} at a time, the rest when those land`, async () => {
        await queueUploads(files('a', 'b', 'c'), to);

        expect(states()).toEqual(['a:sending', 'b:sending', 'c:waiting']);
        expect(uploadsLeft.value).toBe(3);

        pending.get('a')!.land();
        await settle();

        expect(states()).toEqual(['a:done', 'b:sending', 'c:sending']);
    });

    it('takes more while it runs', async () => {
        await queueUploads(files('a', 'b'), to);
        await queueUploads(files('c'), to);

        expect(states()).toEqual(['a:sending', 'b:sending', 'c:waiting']);
    });

    it('a failed one says why, and is tried again on its own', async () => {
        await queueUploads(files('a', 'b'), to);
        pending.get('a')!.fail('a is too large or not allowed.');
        pending.get('b')!.land();
        await settle();

        const failed = uploads.value[0];
        expect(failed.state).toBe('failed');
        expect(failed.error).toBe('a is too large or not allowed.');

        retryUpload(failed.id);
        expect(states()).toEqual(['a:sending', 'b:done']);

        pending.get('a')!.land();
        await settle();
        expect(states()).toEqual(['a:done', 'b:done']);
    });

    it('stopping one takes it off and starts the next', async () => {
        await queueUploads(files('a', 'b', 'c'), to);
        cancelUpload(uploads.value[0].id);
        await settle();

        expect(states()).toEqual(['b:sending', 'c:sending']);
    });

    it('tells the page as each lands, and clears what is finished', async () => {
        const heard: string[] = [];
        const stop = onUploaded((upload) => heard.push(upload.file.name));
        await queueUploads(files('a', 'b'), to);
        pending.get('b')!.land();
        await settle();
        stop();

        expect(heard).toEqual(['b']);

        clearUploads();
        expect(states()).toEqual(['a:sending']);
    });

    it('asks once about files already in the folder, and does as answered', async () => {
        already = [{ ref_id: 'r1', name: 'b', size: 10 }];

        // Skipped: the rest go up
        const skipping = queueUploads(files('a', 'b'), to);
        await settle();
        expect(sameAsk.value?.names).toEqual(['b']);
        sameAsk.value!.answer('skip');
        await skipping;
        expect(sameAsk.value).toBeNull();
        expect(states()).toEqual(['a:sending']);

        // Replaced: that one says so, the others don't
        cancelUpload(uploads.value[0].id);
        const replacing = queueUploads(files('b', 'c'), to);
        await settle();
        sameAsk.value!.answer('replace');
        await replacing;
        expect([sentWith.get('b'), sentWith.get('c')]).toEqual([
            'replace',
            null,
        ]);

        // Stopped there: nothing goes up
        while (uploads.value.length) {
            cancelUpload(uploads.value[0].id);
        }

        const cancelled = queueUploads(files('b'), to);
        await settle();
        sameAsk.value!.answer('cancel');
        await cancelled;
        expect(states()).toEqual([]);
    });
});
