import { defineAsyncComponent } from 'vue';

// The note editor, fetched when it is first drawn: for a page that shows a
// note's text now and then -- a chat's AI answer, a ticket's description --
// and should not carry the editor, its blocks and KaTeX up front.
export default defineAsyncComponent(() => import('./TiptapEditor.vue'));
