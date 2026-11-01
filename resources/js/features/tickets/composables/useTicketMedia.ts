import { ref } from 'vue';
import type { PickedMedia } from '@/components/media/MediaPickerDialog.vue';
import { useMediaViewer } from '@/composables/useMediaViewer';
import { isVideo } from '@/features/tickets/tickets';
import type { Ticket } from '@/features/tickets/tickets';
import type { MediaKind } from '@/lib/drive';
import type { SaveTicket } from './useTicketSave';

// A ticket's pictures and videos: shown in the viewer (a picture edited there
// takes the old one's place), added from the picker, and taken off.
export function useTicketMedia(
    props: { ticket: Ticket; canChange: boolean },
    save: SaveTicket,
) {
    const viewer = useMediaViewer();
    const picking = ref(false);
    const pickKind = ref<MediaKind>('image');

    const pick = (kind: MediaKind) => {
        pickKind.value = kind;
        picking.value = true;
    };

    const showMedia = (index: number) =>
        viewer.open(
            props.ticket.pictures.map((one, at) =>
                isVideo(one)
                    ? { type: 'video' as const, src: one.src, title: one.name }
                    : {
                          type: 'image' as const,
                          src: one.src,
                          alt: one.name,
                          // Edited, the picture takes the old one's place
                          ...(props.canChange
                              ? {
                                    edit: ({ src }: { src: string }) =>
                                        save(
                                            {
                                                pictures:
                                                    props.ticket.pictures.map(
                                                        (picture, each) =>
                                                            each === at
                                                                ? {
                                                                      ...picture,
                                                                      src,
                                                                  }
                                                                : picture,
                                                    ),
                                            },
                                            'Picture edited',
                                        ),
                                }
                              : {}),
                      },
            ),
            index,
        );

    const addMedia = (picked: PickedMedia[]) =>
        save(
            {
                pictures: [
                    ...props.ticket.pictures,
                    ...picked.map(({ src, name, kind }) => ({
                        src,
                        name,
                        kind,
                    })),
                ].slice(0, 12),
            },
            picked.length === 1 ? 'Added' : `${picked.length} added`,
        );

    const takeOff = (index: number) =>
        save(
            {
                pictures: props.ticket.pictures.filter((_, at) => at !== index),
            },
            'Taken off',
        );

    return { picking, pickKind, pick, showMedia, addMedia, takeOff };
}
