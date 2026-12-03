<template>
    <div
        class="editor-surface"
        :class="{ 'is-wide': wide, 'is-nested': nested }"
    >
        <div class="editor-container">
            <!-- Find and replace, kept in sight under the note's bar as it scrolls -->
            <div
                v-if="editor && finding"
                class="sticky top-14 z-20 flex h-0 items-start justify-end print:hidden"
            >
                <NoteFind
                    ref="findBar"
                    v-model:open="finding"
                    :editor="editor"
                    :editable="editable"
                />
            </div>

            <!-- Core Interactive Tiptap Writing Surface -->
            <editor-content :editor="editor" />

            <!-- + / drag handle / block menu in the left gutter -->
            <BlockHandle v-if="editor && editable" :editor="editor" />
        </div>

        <!-- Floating Slash Command Menu (teleported so page coordinates aren't offset by a positioned layout ancestor) -->
        <Teleport to="body">
            <CustomMenu
                v-if="showMenu"
                :items="filteredItems"
                :selected-index="selectedIndex"
                :style="menuStyle"
                @select="executeCommand"
            />
        </Teleport>

        <!-- [[ : the pages there are to link to, by name -->
        <Teleport to="body">
            <CustomMenu
                v-if="pageMenu.showMenu.value"
                :items="pageMenu.filteredItems.value"
                :selected-index="pageMenu.selectedIndex.value"
                :style="pageMenu.menuStyle.value"
                heading="LINK TO A PAGE"
                empty="No page by that name"
                data-test="page-link-menu"
                @select="pageMenu.executeCommand"
            />
        </Teleport>

        <!-- :word : the emoji found for it, once there are some -->
        <Teleport to="body">
            <CustomMenu
                v-if="
                    emojiMenu.showMenu.value &&
                    emojiMenu.filteredItems.value.length
                "
                :items="emojiMenu.filteredItems.value"
                :selected-index="emojiMenu.selectedIndex.value"
                :style="emojiMenu.menuStyle.value"
                heading="EMOJI"
                data-test="emoji-menu"
                @select="emojiMenu.executeCommand"
            />
        </Teleport>

        <!-- Row / column controls while the cursor is inside a table -->
        <TableMenu v-if="editor" :editor="editor" />

        <!-- Open, copy, change or take off the link the caret is in -->
        <LinkMenu v-if="editor && editable" :editor="editor" />
        <CalloutPicker v-if="editor && editable" :editor="editor" />
        <!-- /emoji: the emoji list at the caret -->
        <EmojiInsert v-if="editor && editable" :editor="editor" />

        <!-- A link pasted on its own line: keep it, or make it a card or a map -->
        <LinkPasteMenu
            v-if="editor && editable"
            v-model="pastedLink"
            :editor="editor"
        />

        <!-- LaTeX editor for inline / block math -->
        <MathPopover v-if="editor" ref="mathPopover" :editor="editor" />

        <!-- /image, /video and /model: upload, pick from Drive, or link (a
             YouTube link for a video; a carousel's slides play only files) -->
        <MediaPickerDialog
            v-model:open="showPicker"
            :kind="pickKind"
            :youtube="pickKind !== 'media'"
            @insert="onMediaPicked"
        />

        <!-- Full-size view of images, videos and diagrams; the page has one,
             and an editor inside another uses that -->
        <MediaViewer v-if="!nested" />
    </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue';
import type { Ref } from 'vue';
import { getSchema } from '@tiptap/core';
import type { Editor, Extensions } from '@tiptap/core';
import { Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { toast } from 'vue-sonner';
import { useEventListener } from '@vueuse/core';
import { useEditor, EditorContent } from '@tiptap/vue-3';
import type { Content, JSONContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Collaboration, { isChangeOrigin } from '@tiptap/extension-collaboration';
import UniqueID from '@tiptap/extension-unique-id';
import noteBlocks from '@/features/notes/lib/note-blocks.json';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import type { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { TableKit } from '@tiptap/extension-table';
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics';

// Decoupled Structural Nodes and Composables
import { CalloutNode } from '@/features/notes/nodes/CalloutNode';
import { CodeBlockNode } from '@/features/notes/nodes/CodeBlockNode';
import { CurrentLinePlaceholder } from '@/features/notes/nodes/CurrentLinePlaceholder';
import { EmojiSuggest } from '@/features/notes/nodes/EmojiSuggest';
import { FormulaNode } from '@/features/notes/nodes/FormulaNode';
import {
    PageLinkNode,
    PageLinkSuggest,
} from '@/features/notes/nodes/PageLinkNode';
import type { SlashCommandItem } from '@/features/notes/composables/useSlashCommands';
import { PageBreak } from '@/features/notes/nodes/PageBreak';
import { RevealNode } from '@/features/notes/nodes/RevealNode';
import { BlockAnchors } from '@/features/notes/nodes/BlockAnchors';
import { IgnoreHiding } from '@/features/notes/nodes/IgnoreHiding';
import { PdfHidden } from '@/features/notes/nodes/PdfHidden';
import { FIND_OPEN_EVENT, FindMarks } from '@/features/notes/nodes/FindMarks';
import { SyncedNode } from '@/features/notes/nodes/SyncedNode';
import NoteFind from './NoteFind.vue';
import { ImageNode } from '@/features/notes/nodes/ImageNode';
import { VideoNode } from '@/features/notes/nodes/VideoNode';
import { YouTubeNode } from '@/features/notes/nodes/YouTubeNode';
import { CarouselNode } from '@/features/notes/nodes/CarouselNode';
import { youTubeBlock } from '@/lib/youtube';
import MediaViewer from '@/components/media/MediaViewer.vue';
import MediaPickerDialog from '@/components/media/MediaPickerDialog.vue';
import type { PickedMedia } from '@/components/media/MediaPickerDialog.vue';
import { isImageFile, isVideoFile, uploadToDrive } from '@/lib/drive';
import { isModelFile } from '@/lib/models';
import { modelBlock } from '@/features/notes/lib/model';
import type { PickKind } from '@/lib/drive';
import { markEditorReady } from '@/lib/printReady';
import { useSpellcheck } from '@/composables/useSpellcheck';
import CustomMenu from './CustomMenu.vue';
import TableMenu from './TableMenu.vue';
import LinkMenu from './LinkMenu.vue';
import LinkPasteMenu from './LinkPasteMenu.vue';
import { LinkIcons } from '@/features/notes/nodes/LinkIcons';
import {
    isSafeUrl,
    pastedUrl,
    SAFE_PROTOCOLS,
    shortLabel,
} from '@/features/notes/lib/links';
import BlockHandle from './BlockHandle.vue';
import CalloutPicker from './CalloutPicker.vue';
import EmojiInsert from './EmojiInsert.vue';
import MathPopover from './MathPopover.vue';
import type { MathTarget } from './MathPopover.vue';
import {
    MATH_EDIT_EVENT,
    MEDIA_PICK_EVENT,
} from '@/features/notes/config/commandsConfig';
import type { MediaPick } from '@/features/notes/config/commandsConfig';
import { CustomSlash } from '@/features/notes/composables/useSlashCommands';
import { useMenuRenderer } from '@/features/notes/composables/useMenuRenderer';
import { commandItems } from '@/features/notes/config/commandsConfig';

// Decoupled Styling Layers (Tailwind v4 Integration)
import '../../../../css/editor.css';
import '../../../../css/typography.css';
import 'katex/dist/katex.min.css';

/** A block id, as the app and the collaboration server make them. */
const newBlockId = (): string => {
    let id = '';

    while (id.length < noteBlocks.idLength) {
        id += Math.random().toString(36).slice(2);
    }

    return id.slice(0, noteBlocks.idLength);
};

const props = withDefaults(
    defineProps<{
        // Initial document; only read on mount (key the component to load a different document)
        content?: Content;
        autofocus?: boolean;
        // Use the full page width instead of the 720px reading column
        wide?: boolean;
        // False to only read: a project's viewers
        editable?: boolean;
        // Edited live with others (useShared): the document comes from here, not `content`
        // Inside another editor: a synced block's words, in a note (SyncedBody)
        nested?: boolean;
        // A line kept at the end to carry on writing; a synced block has none, as
        // every note that shows it would have the gap
        trailing?: boolean;
        shared?: {
            document: Y.Doc;
            provider: HocuspocusProvider;
            me: { name: string; color: string };
            refused?: Ref<boolean>;
        } | null;
    }>(),
    {
        content: null,
        autofocus: false,
        wide: false,
        editable: true,
        nested: false,
        trailing: true,
        shared: null,
    },
);

const emit = defineEmits<{
    (e: 'update', content: JSONContent): void;
    // Nested: an arrow out of it, and Ctrl/Cmd+F, which are the note's
    (e: 'leave', way: 'up' | 'down'): void;
    (e: 'find'): void;
}>();

const mathPopover = useTemplateRef('mathPopover');
const editMath = (target: MathTarget) => mathPopover.value?.open(target);

// Follow a document position through edits made while something async (an upload) runs
const trackPosition = (target: Editor, pos: number) => {
    const tracker = {
        pos,
        stop: () => target.off('transaction', follow),
    };
    const follow = ({
        transaction,
    }: {
        transaction: { mapping: { map: (pos: number) => number } };
    }) => {
        tracker.pos = transaction.mapping.map(tracker.pos);
    };
    target.on('transaction', follow);
    return tracker;
};

const insertMediaAt = (
    target: Editor,
    pos: number,
    media: PickedMedia<PickKind>,
) => {
    const at = Math.min(pos, target.state.doc.content.size);
    // A YouTube link plays in YouTube's own player
    const node =
        media.kind === 'model'
            ? modelBlock(media.src, media.name)
            : media.kind === 'video'
              ? (youTubeBlock(media.src) ?? {
                    type: 'video',
                    attrs: { src: media.src, title: media.name },
                })
              : { type: 'image', attrs: { src: media.src, alt: media.name } };
    target.chain().insertContentAt(at, node).run();
    return target.state.selection.to;
};

// What a pasted or dropped file can become in a note
const isMediaFile = (file: File) =>
    isImageFile(file) || isVideoFile(file) || isModelFile(file);

// Pasted / dropped files: save each to the Drive, then place it where it was pasted or dropped
const uploadMedia = async (files: File[], pos: number) => {
    const target = editor.value;
    if (!target) return;

    const tracker = trackPosition(target, pos);
    const loading = toast.loading(
        files.length > 1 ? `Uploading ${files.length} files…` : 'Uploading…',
    );

    try {
        for (const file of files) {
            try {
                // A video can take a while; say how far along it is
                const stored = await uploadToDrive(file, (fraction) =>
                    toast.loading(
                        `Uploading ${file.name}… ${Math.round(fraction * 100)}%`,
                        { id: loading },
                    ),
                );
                if (target.isDestroyed) return;
                tracker.pos = insertMediaAt(target, tracker.pos, {
                    kind: isModelFile(file)
                        ? 'model'
                        : isVideoFile(file)
                          ? 'video'
                          : 'image',
                    src: stored.url,
                    name: stored.name,
                });
            } catch (error) {
                toast.error((error as Error).message);
            }
        }
    } finally {
        tracker.stop();
        toast.dismiss(loading);
    }
};

// /image and /video open the picker; its choice goes where the command was typed
const showPicker = ref(false);

// ---- find and replace (NoteFind) ----
const finding = ref(false);
const findBar = useTemplateRef('findBar');

/** The find bar opened, or focused again, looking for the words picked out. */
function openFind() {
    const { state } = editor.value ?? {};
    const picked = state
        ? state.doc.textBetween(state.selection.from, state.selection.to)
        : '';
    const short = picked.length <= 100 && !picked.includes('\n') ? picked : '';

    finding.value = true;
    void nextTick(() => findBar.value?.begin(short));
}

// Closed: back to writing where the caret was
watch(finding, (open) => !open && editor.value?.view.focus());
const pickKind = ref<PickKind>('image');
let pickPos = 0;
// What is picked goes into a new carousel (/carousel)
let pickCarousel = false;

const onMediaPicked = (picked: PickedMedia<PickKind>[]) => {
    const target = editor.value;
    if (!target) return;

    if (pickCarousel) {
        const slides = picked
            .filter((media) => media.kind !== 'model')
            .map((media) =>
                media.kind === 'video'
                    ? {
                          type: 'video',
                          attrs: { src: media.src, title: media.name },
                      }
                    : {
                          type: 'image',
                          attrs: { src: media.src, alt: media.name },
                      },
            );

        if (slides.length) {
            target
                .chain()
                .insertContentAt(
                    Math.min(pickPos, target.state.doc.content.size),
                    {
                        type: 'carousel',
                        content: slides,
                    },
                )
                .focus()
                .run();
        }

        return;
    }

    let pos = pickPos;
    for (const media of picked) pos = insertMediaAt(target, pos, media);
    target.commands.focus();
};

const spellcheck = useSpellcheck();

// Initialize the reactive menu overlay and scroll-tracking mechanics
const {
    showMenu,
    selectedIndex,
    menuStyle,
    filteredItems,
    executeCommand,
    suggestionRenderOptions,
    searchQuery,
} = useMenuRenderer(commandItems);

// [[ opens the same kind of menu, on the pages found for what is typed
const pagesFound = ref<SlashCommandItem[]>([]);
const pageMenu = useMenuRenderer(pagesFound);

// :word opens it on the emoji found
const emojiFound = ref<SlashCommandItem[]>([]);
const emojiMenu = useMenuRenderer(emojiFound);

/** The first kind of block in a shared document that `known` has no node for. */
const unknownKind = (
    parent: Y.XmlFragment | Y.XmlElement,
    known: Record<string, unknown>,
): string | null => {
    for (const child of parent.toArray()) {
        if (child instanceof Y.XmlElement) {
            const kind = known[child.nodeName]
                ? unknownKind(child, known)
                : child.nodeName;

            if (kind) {
                return kind;
            }
        }
    }

    return null;
};

/** A document with the kinds `known` has no node for left out. */
const withoutUnknown = (
    node: JSONContent,
    known: Record<string, unknown>,
): JSONContent => ({
    ...node,
    ...(node.content
        ? {
              content: node.content
                  .filter((child) => child.type && known[child.type])
                  .map((child) => withoutUnknown(child, known)),
          }
        : {}),
});

const unknownBlock = ref<string | null>(null);

const askToReload = () =>
    toast('This note has something this page can’t show', {
        description: 'Reload to see and edit all of it.',
        duration: Infinity,
        action: { label: 'Reload', onClick: () => window.location.reload() },
    });

// Initialize Core Tiptap Instance with all verified plugins
const extensions: Extensions = [
    StarterKit.configure({
        blockquote: {},
        // 💡 Turn off standard code blocks to prevent layout collision with our interactive NodeView
        codeBlock: false,
        ...(props.trailing ? {} : { trailingNode: false as const }),
        // Shared, undo is the collaboration's own: it takes back only your edits
        ...(props.shared ? { undoRedo: false as const } : {}),
        // A link typed without a scheme is https, and only a safe scheme
        // is a link at all; LinkIcons opens them, so a click while writing
        // only puts the caret in one
        // Code is never spell-checked: an address, a class name, a path
        // is not a misspelt word
        code: { HTMLAttributes: { spellcheck: 'false' } },
        link: {
            // Nor is a link, so often its address written short
            HTMLAttributes: { spellcheck: 'false' },
            openOnClick: false,
            defaultProtocol: 'https',
            // Told to the page's link finder by its first editor alone: it
            // warns of a scheme given once it has started
            protocols: props.nested
                ? []
                : SAFE_PROTOCOLS.filter((scheme) => !scheme.startsWith('http')),
            isAllowedUri: (url, { defaultValidate }) =>
                isSafeUrl(url) && defaultValidate(url),
        },
    }),

    // Each link's site icon before it, and Ctrl/Cmd+click to open it
    LinkIcons,

    // Every block carries a short id of its own, so one can be read or
    // changed alone -- over MCP, say (App\Support\Note\NoteBlocks). A block
    // someone else wrote arrives with theirs, so only this editor's own
    // changes are given ids here.
    UniqueID.configure({
        types: noteBlocks.types,
        attributeName: noteBlocks.attribute,
        generateID: newBlockId,
        filterTransaction: (transaction) => !isChangeOrigin(transaction),
    }),

    // Blocks kept in the note but left out of its PDF (BlockMenu turns it on)
    PdfHidden,
    BlockAnchors,
    IgnoreHiding,
    // Where the printed note starts a new page (/page break)
    PageBreak,

    // Shared: one document for everyone, and where each of the others is typing
    ...(props.shared
        ? [
              Collaboration.configure({ document: props.shared.document }),
              CollaborationCaret.configure({
                  provider: props.shared.provider,
                  user: props.shared.me,
              }),
          ]
        : []),

    // Custom isolated structural Callout and CodeBlock view modules
    CalloutNode,
    // Kept out of sight until its line is clicked: answers, a hint
    RevealNode,
    CodeBlockNode,

    // Task List configurations
    TaskList,
    TaskItem.configure({
        nested: true,
        HTMLAttributes: {
            class: 'task-item-element',
        },
    }),

    // Tables (Tab / Shift-Tab move between cells; drag column edges to resize)
    TableKit.configure({
        table: {
            resizable: true,
            HTMLAttributes: { class: 'tiptap-table' },
        },
    }),

    // LaTeX math via KaTeX: $$x^2$$ inline, a line of $$$…$$$ for a block; click a formula to edit it
    // (registered separately so block equations render in KaTeX display mode)
    InlineMath.configure({
        onClick: (_node, pos) =>
            props.editable && editMath({ type: 'inline', pos }),
    }),
    BlockMath.configure({
        katexOptions: { displayMode: true },
        onClick: (_node, pos) =>
            props.editable && editMath({ type: 'block', pos }),
    }),

    // Live values, {{ … }}: a formula kept in the text, shown as what it comes to now
    FormulaNode,

    // A link to another page by its name, [[ … ]], and the pages offered
    // as one is typed
    PageLinkNode,
    ...(props.editable
        ? [
              PageLinkSuggest(
                  pageMenu.suggestionRenderOptions as any,
                  (items) => (pagesFound.value = items),
              ),
              // :word, the emoji found for it
              EmojiSuggest(
                  emojiMenu.suggestionRenderOptions as any,
                  (items) => (emojiFound.value = items),
              ),
          ]
        : []),

    // Images and videos from the Drive or a link (see ImageNode, VideoNode),
    // YouTube videos in YouTube's player, and several pictures and videos
    // shown one at a time (CarouselNode)
    ImageNode,
    VideoNode,
    YouTubeNode,
    CarouselNode,

    // Notion-style placeholder on the current empty line (see CurrentLinePlaceholder for why not Placeholder)
    CurrentLinePlaceholder,

    // Words shown in several notes at once, each with its own editor
    SyncedNode,

    // The find bar's matches lit in the text, and Ctrl/Cmd+F to open it
    FindMarks.configure({
        onOpen: () => (props.nested ? emit('find') : openFind()),
    }),

    // Slash commands pipeline hook injection
    CustomSlash(suggestionRenderOptions as any, ({ query }) => {
        searchQuery.value = query;
        return filteredItems.value;
    }),
];

// The document can be there before the editor is -- the copy kept in this
// browser -- and then nothing arrives for guardUnknown (below) to look
// through first: it is looked through here, and one with a kind this page
// doesn't know is only read, never bound to the editor
const before = props.shared?.document.getXmlFragment('default');

if (before?.length) {
    unknownBlock.value = unknownKind(before, getSchema(extensions).nodes);
}

const unbound = unknownBlock.value !== null;

const editor = useEditor({
    extensions: unbound
        ? extensions.filter(
              ({ name }) =>
                  !['collaboration', 'collaborationCaret'].includes(name),
          )
        : extensions,
    content:
        unbound && before
            ? withoutUnknown(
                  yXmlFragmentToProsemirrorJSON(before),
                  getSchema(extensions).nodes,
              )
            : props.shared
              ? undefined
              : props.content,
    editable: props.editable && !unbound,
    autofocus: props.autofocus ? 'end' : false,
    editorProps: {
        // The prose is checked unless the person turned it off (Settings →
        // Appearance); code, links and diagram sources say no for themselves
        attributes: { spellcheck: spellcheck.value ? 'true' : 'false' },
        handleKeyDown: (view, event) =>
            props.nested && (toEnd(view, event) || leaving(view, event)),
        handlePaste: (view, event) => {
            const files = Array.from(event.clipboardData?.files ?? []).filter(
                isMediaFile,
            );
            if (files.length) {
                void uploadMedia(files, view.state.selection.from);
                return true;
            }

            return pasteLink(
                view.state,
                event.clipboardData?.getData('text/plain') ?? '',
            );
        },
        handleDrop: (view, event, _slice, moved) => {
            // Moving a block inside the editor is ProseMirror's job
            if (moved) return false;

            const files = Array.from(event.dataTransfer?.files ?? []).filter(
                isMediaFile,
            );
            if (!files.length) return false;

            const drop = view.posAtCoords({
                left: event.clientX,
                top: event.clientY,
            });
            void uploadMedia(files, drop?.pos ?? view.state.selection.from);
            return true;
        },
    },
    onCreate: () => {
        markEditorReady();

        if (unbound) {
            askToReload();
        }
    },
    onUpdate: ({ editor }) => {
        emit('update', editor.getJSON());
    },
});

/**
 * Nested, Ctrl+Home and Ctrl+End (⌘↑ and ⌘↓) stay in it: left to the browser
 * they go to the ends of the note it is in.
 */
const toEnd = (view: EditorView, event: KeyboardEvent): boolean => {
    const side =
        (event.ctrlKey && { Home: 'start', End: 'end' }[event.key]) ||
        (event.metaKey && { ArrowUp: 'start', ArrowDown: 'end' }[event.key]);

    if (!side) {
        return false;
    }

    const { doc, selection, tr } = view.state;
    const { $head } =
        side === 'start' ? Selection.atStart(doc) : Selection.atEnd(doc);

    view.dispatch(
        tr
            .setSelection(
                TextSelection.between(
                    event.shiftKey ? selection.$anchor : $head,
                    $head,
                ),
            )
            .scrollIntoView(),
    );
    event.preventDefault();

    return true;
};

/**
 * Nested, an arrow up from its first line or down from its last goes out to
 * the note. A menu open here (/, [[, :) has its arrows first.
 */
const leaving = (view: EditorView, event: KeyboardEvent): boolean => {
    const way = { ArrowUp: 'up', ArrowDown: 'down' }[event.key] as
        | 'up'
        | 'down'
        | undefined;
    const { selection, doc } = view.state;

    if (
        !way ||
        !selection.empty ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        showMenu.value ||
        pageMenu.showMenu.value ||
        emojiMenu.showMenu.value
    ) {
        return false;
    }

    const edge = way === 'up' ? Selection.atStart(doc) : Selection.atEnd(doc);

    if (!selection.$from.sameParent(edge.$from) || !view.endOfTextblock(way)) {
        return false;
    }

    emit('leave', way);

    return true;
};

// ---- a link pasted ----

const pastedLink = ref<{ pos: number; url: string } | null>(null);

/**
 * A bare link pasted. Over chosen text, it links the text (the Link
 * extension's own linkOnPaste). On a line of its own, a YouTube link is its
 * player; any other goes in as a link and LinkPasteMenu offers a card or a
 * map instead. Anywhere else, it goes in
 * written short -- "example.com/a-long-pa…" -- linking the whole of it.
 */
const pasteLink = (state: EditorState, text: string) => {
    const { selection } = state;

    if (!selection.empty || !editor.value) {
        return false;
    }

    const parent = selection.$from.parent;
    const alone = parent.type.name === 'paragraph' && parent.content.size === 0;
    // Asked first: a YouTube address is one written without https:// too,
    // which is no link to pastedUrl -- the Link extension would take it
    const youtube = alone ? youTubeBlock(text) : null;

    if (youtube) {
        const line = selection.$from.before();

        editor.value
            .chain()
            .insertContentAt(
                { from: line, to: line + parent.nodeSize },
                youtube,
            )
            .run();
        pastedLink.value = null;

        return true;
    }

    const url = pastedUrl(text);

    if (!url || !isSafeUrl(url)) {
        return false;
    }

    editor.value
        .chain()
        .insertContent({
            type: 'text',
            text: shortLabel(url),
            marks: [{ type: 'link', attrs: { href: url } }],
        })
        // What is typed next is not part of the link
        .unsetMark('link')
        .run();

    pastedLink.value = alone ? { pos: selection.$from.before(), url } : null;

    return true;
};

// Slash commands insert a formula and ask for it to be opened for editing
useEventListener(
    () => editor.value?.view.dom,
    MATH_EDIT_EVENT,
    (event: Event) => editMath((event as CustomEvent<MathTarget>).detail),
);

// Ctrl/Cmd+F in a synced block here looks through this note
useEventListener(
    () => editor.value?.view.dom,
    FIND_OPEN_EVENT,
    () => (props.nested ? emit('find') : openFind()),
);

// The /image, /video and /model slash commands ask for the picker
useEventListener(
    () => editor.value?.view.dom,
    MEDIA_PICK_EVENT,
    (event: Event) => {
        const pick = (event as CustomEvent<MediaPick>).detail;
        const asked = typeof pick === 'string' ? { kind: pick } : pick;

        pickKind.value = asked.kind;
        pickPos = asked.pos ?? editor.value?.state.selection.from ?? 0;
        pickCarousel = asked.carousel ?? false;
        showPicker.value = true;
    },
);

// Words by the language's own rules, so Thai -- written without spaces -- counts too
const words = new Intl.Segmenter(undefined, { granularity: 'word' });

defineExpose({
    /** The find bar, for the note's menu. */
    find: openFind,
    /** How long the note is, for its menu. */
    stats: () => {
        const text = editor.value?.getText({ blockSeparator: '\n' }) ?? '';
        let count = 0;

        for (const segment of words.segment(text)) {
            if (segment.isWordLike) count++;
        }

        return { words: count, characters: text.replace(/\s/g, '').length };
    },
    /** Its document as it is now, and its words. */
    json: () => editor.value?.getJSON(),
    text: () => editor.value?.getText({ blockSeparator: '\n' }) ?? '',
    focusAt: (side: 'start' | 'end') => {
        editor.value?.view.focus();
        editor.value?.commands.setTextSelection(
            side === 'start'
                ? Selection.atStart(editor.value.state.doc).from
                : Selection.atEnd(editor.value.state.doc).to,
        );
        editor.value?.commands.scrollIntoView();
    },
    focus: () => {
        // commands.focus() defers DOM focus to the next frame, so keystrokes typed right away would be lost
        editor.value?.view.focus();
        editor.value?.commands.focus('start');
    },
});

// ---- a block this page doesn't know ----
//
// Shared, a kind of block newer than this page's code (the app updated while
// it was open, or written over MCP before the build caught up) can't be
// shown -- and the binding deletes from the shared document what it can't
// show, for everyone. So before it sees anything that arrives, the document
// is looked through: if it holds a kind this editor has no node for, the
// binding is let go first, and the page asks to be reloaded.

const guardUnknown = (transaction: Y.Transaction) => {
    const target = editor.value;

    // What this page writes it knows; only what arrives is looked through
    if (!target || !props.shared || transaction.local || unknownBlock.value) {
        return;
    }

    const kind = unknownKind(
        props.shared.document.getXmlFragment('default'),
        target.schema.nodes,
    );

    if (!kind) {
        return;
    }

    unknownBlock.value = kind;
    // The binding, its undo and its cursors taken out altogether: only let
    // go, it would be taken up again -- and the document drawn afresh, the
    // unknown block deleted -- the next time any plugin is added
    for (const plugin of ['y-sync', 'y-undo', 'yjs-cursor']) {
        target.unregisterPlugin(plugin);
    }
    target.setEditable(false);
    // What it does know, shown to read -- drawn from the shared document,
    // which nothing here writes to any more
    target.commands.setContent(
        withoutUnknown(
            yXmlFragmentToProsemirrorJSON(
                props.shared.document.getXmlFragment('default'),
            ),
            target.schema.nodes,
        ),
        { emitUpdate: false },
    );
    askToReload();
};

props.shared?.document.on('beforeObserverCalls', guardUnknown);
onBeforeUnmount(() =>
    props.shared?.document.off('beforeObserverCalls', guardUnknown),
);

// Shared, and the server won't let this page in (an older build, say): what
// is typed here would go nowhere, so nothing can be. The props stay as they
// are -- the menus that come and go with them move their own elements
watch(
    () => props.shared?.refused?.value,
    (refused) => refused && editor.value?.setEditable(false),
);

onBeforeUnmount(() => {
    editor.value?.destroy();
});
</script>
