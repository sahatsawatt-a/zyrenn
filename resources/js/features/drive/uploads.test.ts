import { beforeEach, describe, expect, it, vi } from 'vitest';

// Each upload waits until the test says how it ends
const pending = new Map<
    string,
    { land: () => void; fail: (why: string) => void }
>();

vi.mock('@/lib/drive', () => {
    class UploadStopped extends Error {}

    return {
        UploadStopped,
        uploadToDrive: (
            file: File,
            onProgress: (fraction: number) => void,
            where: { request?: (request: { abort: () => void }) => void },
        ) =>
            new Promise((resolve, reject) => {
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
        await settle();
    });

    it(`sends ${AT_ONCE} at a time, the rest when those land`, async () => {
        queueUploads(files('a', 'b', 'c'), to);

        expect(states()).toEqual(['a:sending', 'b:sending', 'c:waiting']);
        expect(uploadsLeft.value).toBe(3);

        pending.get('a')!.land();
        await settle();

        expect(states()).toEqual(['a:done', 'b:sending', 'c:sending']);
    });

    it('takes more while it runs', async () => {
        queueUploads(files('a', 'b'), to);
        queueUploads(files('c'), to);

        expect(states()).toEqual(['a:sending', 'b:sending', 'c:waiting']);
    });

    it('a failed one says why, and is tried again on its own', async () => {
        queueUploads(files('a', 'b'), to);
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
        queueUploads(files('a', 'b', 'c'), to);
        cancelUpload(uploads.value[0].id);
        await settle();

        expect(states()).toEqual(['b:sending', 'c:sending']);
    });

    it('tells the page as each lands, and clears what is finished', async () => {
        const heard: string[] = [];
        const stop = onUploaded((upload) => heard.push(upload.file.name));
        queueUploads(files('a', 'b'), to);
        pending.get('b')!.land();
        await settle();
        stop();

        expect(heard).toEqual(['b']);

        clearUploads();
        expect(states()).toEqual(['a:sending']);
    });
});
