<?php

namespace App\Support\Chat;

use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\YouTube;

/**
 * An agent's Markdown as the note editor's document, converted by the same
 * code that reads a note over MCP, so a chat shows headings, lists, code,
 * tables and formulas exactly as a note does.
 *
 * One difference: a model's picture or video from outside would load the
 * moment it is shown, and its address can carry what the model was told. So
 * only the ones in the Drive stay; the others are shown as text, address and
 * all, and open only if the user chooses to follow them. A YouTube player
 * stays its link, for the same reason.
 */
class ChatMarkdown
{
    /**
     * Whether words someone typed are written as Markdown at all -- bold,
     * italic, struck out, code, a link, a heading, a list, a quote, a rule --
     * so a message of plain words stays plain, and costs nothing to show.
     */
    public static function looksLike(string $words): bool
    {
        return (bool) preg_match(
            '/\*\*\S|__\S|~~\S|`|\[[^\]\n]+\]\([^)\s]+\)|(?<![\w*])\*[^*\s][^*\n]*\*(?![\w*])|(?<![\w_])_[^_\s][^_\n]*_(?![\w_])|^\s{0,3}(#{1,6}\s|[-*+]\s|\d{1,3}[.)]\s|>\s?|(-\s?){3,}$|(\*\s?){3,}$)/mu',
            $words,
        );
    }

    /**
     * @return array{type: string, content: array<int, array<string, mixed>>}
     */
    public static function toDoc(string $markdown): array
    {
        $doc = TiptapMarkdown::toDoc($markdown);
        $doc['content'] = self::withoutRemoteMedia($doc['content']);

        return $doc;
    }

    /**
     * @param  array<int, array<string, mixed>>  $nodes
     * @return array<int, array<string, mixed>>
     */
    private static function withoutRemoteMedia(array $nodes): array
    {
        // A chat has no carousel or synced block: what each holds, one after another
        $nodes = array_merge(...array_map(
            fn (array $node) => in_array($node['type'] ?? null, ['carousel', 'synced'], true) ? array_values($node['content'] ?? []) : [$node],
            array_values($nodes),
        ));

        return array_map(function (array $node) {
            if (in_array($node['type'] ?? null, ['image', 'video'], true) && ! self::inDrive((string) ($node['attrs']['src'] ?? ''))) {
                $label = $node['type'] === 'image' ? 'Picture' : 'Video';

                return [
                    'type' => 'paragraph',
                    'content' => [['type' => 'text', 'text' => "[{$label} not shown: ".($node['attrs']['src'] ?? '').']']],
                ];
            }

            if (($node['type'] ?? null) === YouTube::NODE) {
                $url = YouTube::url((string) ($node['attrs']['video'] ?? ''), is_int($node['attrs']['start'] ?? null) ? $node['attrs']['start'] : null);

                return [
                    'type' => 'paragraph',
                    'content' => [['type' => 'text', 'text' => ($node['attrs']['caption'] ?? null) ?: $url, 'marks' => [['type' => 'link', 'attrs' => ['href' => $url]]]]],
                ];
            }

            if (isset($node['content']) && is_array($node['content'])) {
                $node['content'] = self::withoutRemoteMedia($node['content']);
            }

            return $node;
        }, $nodes);
    }

    private static function inDrive(string $src): bool
    {
        return (bool) preg_match('~^/drive/files/[a-z0-9]+$~i', $src);
    }
}
