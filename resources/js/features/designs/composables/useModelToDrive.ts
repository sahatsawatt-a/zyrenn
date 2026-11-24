import { toast } from 'vue-sonner';
import { useMediaViewer } from '@/composables/useMediaViewer';
import { uploadToDrive } from '@/lib/drive';

// A model file made from a design put in the Drive, said with a toast that
// opens it in the viewer -- the design's own export and its parts to make.
// The caller catches what goes wrong and says it.
export function useModelToDrive() {
    const viewer = useMediaViewer();

    return async (file: File) => {
        const stored = await uploadToDrive(file);
        toast.success(`${stored.name} is in the Drive.`, {
            action: {
                label: 'Look at it',
                onClick: () =>
                    viewer.open([
                        { type: 'model', src: stored.url, title: stored.name },
                    ]),
            },
        });
    };
}
