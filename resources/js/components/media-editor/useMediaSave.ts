import { useLocalStorage } from '@vueuse/core';
import { computed, ref } from 'vue';
import type { Ref } from 'vue';
import { toast } from 'vue-sonner';
import type { DriveFile } from '@/lib/drive';
import { loudnessSaid, makeMediaEdit, renderOf } from '@/lib/mediaEdit';
import type { MediaEdit, Render } from '@/lib/mediaEdit';

// The video editor's Save: the edit sent to the video service, as a copy or
// in the video's place, and followed until it is made.

export type SaveAs = 'copy' | 'replace';

export function useMediaSave(
    edit: Ref<MediaEdit | null>,
    opened: Ref<DriveFile | null>,
    playing: Ref<boolean>,
    made: (file: DriveFile) => void,
) {
    const saveAs = useLocalStorage<SaveAs>('media-editor.save-as', 'copy');
    const render = ref<Render | null>(null);
    const saving = computed(
        () =>
            render.value !== null &&
            !['done', 'failed'].includes(render.value.state),
    );

    async function save() {
        if (!edit.value || !opened.value) {
            return;
        }

        playing.value = false;
        render.value = { state: 'waiting', say: '' };

        try {
            // Words left empty are not words
            edit.value.texts = edit.value.texts.filter((words) =>
                words.text.trim(),
            );
            const id = await makeMediaEdit(
                opened.value.ref_id,
                edit.value,
                saveAs.value,
            );

            // Followed until it is made
            for (;;) {
                await new Promise((done) => setTimeout(done, 1000));
                render.value = await renderOf(id);

                if (render.value.state === 'done' && render.value.file) {
                    toast.success(
                        saveAs.value === 'replace'
                            ? 'Replaced. The original is kept in your Drive.'
                            : `Saved as “${render.value.file.name}”.`,
                        render.value.loudness
                            ? {
                                  description: loudnessSaid(
                                      render.value.loudness,
                                  ),
                              }
                            : undefined,
                    );
                    made(render.value.file);
                    break;
                }

                if (render.value.state === 'failed') {
                    throw new Error(
                        render.value.error ?? 'The video could not be made.',
                    );
                }
            }
        } catch (error) {
            toast.error((error as Error).message);
        } finally {
            render.value = null;
        }
    }

    return { saveAs, render, saving, save };
}
