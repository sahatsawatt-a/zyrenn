import { toast } from 'vue-sonner';
import { copyToClipboard } from '@/lib/utils';

/**
 * A link to one message copied: opened, the room scrolls back to it and
 * lights it up (chats/Show.vue's ?message=).
 */
export async function copyMessageLink(id: number): Promise<void> {
    const link = new URL(window.location.pathname, window.location.origin);
    link.searchParams.set('message', String(id));

    try {
        await copyToClipboard(link.href);
        toast.success('Link to the message copied');
    } catch {
        toast.error('Couldn’t copy the link');
    }
}
