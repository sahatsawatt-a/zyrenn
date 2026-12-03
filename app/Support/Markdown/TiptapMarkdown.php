<?php

namespace App\Support\Markdown;

/**
 * Converts between the note editor's Tiptap JSON and Markdown, so MCP clients
 * can read and write notes as text.
 *
 * Supported blocks: paragraphs, headings, bullet / ordered / task lists (nested),
 * blockquotes, code blocks (incl. mermaid), callouts (`:::callout 💡` … `:::`),
 * GFM tables, horizontal rules, images, videos, carousels of them
 * (`:::carousel` … `:::`), words shown in several notes (`:::synced` … `:::`,
 * settled when the note is saved: App\Support\Note\SyncedBlocks), YouTube players (the link on a line of its own)
 * and `$$` math blocks. Inline: bold, italic,
 * strike, code, links, `[[Page]]` links to another page by its name, and `$…$` math
 * (pandoc rules: no space inside the dollars, so "$5 and $10" stays text). A single newline inside a paragraph is a hard break.
 */
class TiptapMarkdown
{
    /**
     * @param  array<string, mixed>|null  $doc
     */
    public static function toMarkdown(?array $doc): string
    {
        return (new TiptapToMarkdown)->convert($doc);
    }

    /**
     * @return array{type: string, content: array<int, array<string, mixed>>}
     */
    public static function toDoc(string $markdown): array
    {
        return (new MarkdownToTiptap)->convert($markdown);
    }

    /**
     * The words a code block holds, as written.
     *
     * @param  array<string, mixed>  $node
     */
    public static function codeText(array $node): string
    {
        return implode('', array_map(fn ($child) => is_array($child) ? (string) ($child['text'] ?? '') : '', $node['content'] ?? []));
    }
}
