// A note read through its public link (pages/notes/Public): the link's
// secret while one is shown, null on every other page. What only a signed-in
// reader can have -- a board, a table, a link's preview, a score kept on the
// server -- looks here first and keeps to the page itself.
import { ref } from 'vue';

export const publicNote = ref<string | null>(null);
