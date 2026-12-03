<?php

namespace App\Support\Markdown;

use App\Support\Markdown\Extension\Callout;
use App\Support\Note\SyncedBlocks;
use App\Support\Note\YouTube;

/**
 * Writes the note editor's Tiptap JSON as Markdown, one small writer per node
 * type (the same shape as Tiptap's own `renderMarkdown`).
 */
final class TiptapToMarkdown
{
    /**
     * Portable, it writes only what any Markdown viewer reads -- for files
     * that leave the app: a callout as a quote, a reveal as <details>, no
     * page breaks. Otherwise it writes what MarkdownToTiptap reads back.
     * Plain, it writes text to read as it is (NoteText): no marks, headings
     * underlined, links as their words and where they go, pictures and
     * videos named, code as it is.
     */
    public function __construct(private bool $portable = false, private bool $plain = false) {}

    /**
     * @param  array<string, mixed>|null  $doc
     */
    public function convert(?array $doc): string
    {
        if (! $doc || empty($doc['content'])) {
            return '';
        }

        return rtrim($this->blocksToMarkdown($doc['content']))."\n";
    }

    /**
     * A video block, written the way Markdown carries one: as HTML, on a line
     * of its own (MarkdownToTiptap reads it back as a video).
     */
    public static function video(string $src, ?string $title = null): string
    {
        $attribute = fn (string $value) => htmlspecialchars($value, ENT_QUOTES | ENT_HTML5);

        return '<video src="'.$attribute($src).'"'
            .($title !== null && $title !== '' ? ' title="'.$attribute($title).'"' : '')
            .'></video>';
    }

    /**
     * A picture on a line of its own; brackets in its words are escaped, so
     * they don't end them.
     */
    public static function image(string $src, ?string $alt = null): string
    {
        return '!['.str_replace(['[', ']', "\n"], ['\\[', '\\]', ' '], (string) $alt).']('.$src.')';
    }

    /**
     * A carousel as its fence, a line each for its pictures and videos
     * (MarkdownToTiptap reads it back). Portable, its pictures and videos one
     * after another, as any viewer shows them.
     *
     * @param  array<int, array<string, mixed>>  $content
     */
    private function carousel(array $content): string
    {
        if ($this->portable) {
            return $this->blocksToMarkdown($content);
        }

        $lines = array_map(fn (array $one) => $this->blockToMarkdown($one), $content);

        return ":::carousel\n".implode("\n", array_filter($lines, fn (string $line) => $line !== ''))."\n:::";
    }

    /**
     * @param  array<int, array<string, mixed>>  $blocks
     */
    private function blocksToMarkdown(array $blocks): string
    {
        $parts = [];

        foreach ($blocks as $block) {
            // Nothing a viewer would show, and nothing left in its place
            if (($this->portable || $this->plain) && ($block['type'] ?? '') === 'pageBreak') {
                continue;
            }

            $parts[] = $this->blockToMarkdown($block);
        }

        return implode("\n\n", $parts);
    }

    /**
     * @param  array<string, mixed>  $block
     */
    private function blockToMarkdown(array $block): string
    {
        $content = $block['content'] ?? [];
        $attrs = $block['attrs'] ?? [];

        if ($this->plain) {
            $plain = $this->plainBlock($block);

            if ($plain !== null) {
                return $plain;
            }
        }

        return match ($block['type'] ?? '') {
            'heading' => str_repeat('#', (int) ($attrs['level'] ?? 1)).' '.$this->inlineToMarkdown($content),
            'bulletList' => $this->listToMarkdown($content, fn () => '- '),
            'orderedList' => $this->listToMarkdown($content, fn (int $i) => (($attrs['start'] ?? 1) + $i).'. '),
            'taskList' => $this->listToMarkdown($content, fn (int $i, array $item) => '- ['.(($item['attrs']['checked'] ?? false) ? 'x' : ' ').'] '),
            'blockquote' => $this->prefixLines($this->blocksToMarkdown($content), '> '),
            'codeBlock' => $this->codeBlockToMarkdown($block),
            'callout' => $this->portable
                ? $this->portableCallout((string) ($attrs['icon'] ?? '💡'), $content)
                : ':::callout '.($attrs['icon'] ?? '💡').(in_array($attrs['color'] ?? null, Callout::COLORS, true) ? ' '.$attrs['color'] : '')."\n".$this->blocksToMarkdown($content)."\n:::",
            // Kept out of sight until asked for; its line is what follows "reveal"
            'reveal' => $this->portable
                ? $this->portableReveal(trim(str_replace("\n", ' ', (string) ($attrs['title'] ?? 'Answer'))), $content)
                : ':::reveal '.trim(str_replace("\n", ' ', (string) ($attrs['title'] ?? 'Answer')))."\n".$this->blocksToMarkdown($content)."\n:::",
            // Words shown in several notes: its ref_id, and what it says when that came with it
            SyncedBlocks::NODE => $this->portable || $this->plain
                ? $this->blocksToMarkdown($content)
                : rtrim(':::synced '.($attrs['ref'] ?? ''))."\n".($content === [] ? '' : $this->blocksToMarkdown($content)."\n").':::',
            'table' => $this->tableToMarkdown($content),
            'horizontalRule' => '---',
            // Invisible in any other Markdown viewer, and not mistaken for words
            'pageBreak' => MarkdownToTiptap::PAGE_BREAK,
            'blockMath' => "$$\n".($attrs['latex'] ?? '')."\n$$",
            'image' => self::image((string) ($attrs['src'] ?? ''), $attrs['alt'] ?? null),
            'carousel' => $this->carousel($content),
            'video' => $this->portable
                ? self::portableVideo((string) ($attrs['src'] ?? ''), $attrs['title'] ?? null)
                : self::video((string) ($attrs['src'] ?? ''), $attrs['title'] ?? null),
            YouTube::NODE => $this->youtube($attrs),
            default => $this->inlineToMarkdown($content),
        };
    }

    /**
     * A block as plain text, or null where Markdown already reads as plain:
     * lists, quotes, tables, rules, code.
     *
     * @param  array<string, mixed>  $block
     */
    private function plainBlock(array $block): ?string
    {
        $content = $block['content'] ?? [];
        $attrs = $block['attrs'] ?? [];
        $named = fn (string $kind, mixed $name) => '['.$kind.(trim((string) $name) !== '' ? ': '.trim(str_replace("\n", ' ', (string) $name)) : '').']';

        switch ($block['type'] ?? '') {
            case 'heading':
                $text = $this->inlineToMarkdown($content);
                $level = (int) ($attrs['level'] ?? 1);
                $width = max(3, mb_strwidth($text));

                return match ($level) {
                    1 => $text."\n".str_repeat('=', $width),
                    2 => $text."\n".str_repeat('-', $width),
                    default => $text,
                };
            case 'callout':
                return $this->portableCallout((string) ($attrs['icon'] ?? '💡'), $content);
            case 'reveal':
                return trim(str_replace("\n", ' ', (string) ($attrs['title'] ?? 'Answer')) ?: 'Answer')."\n\n".$this->blocksToMarkdown($content);
            case 'codeBlock':
                return rtrim(implode('', array_map(fn (array $node) => $node['text'] ?? '', $content)));
            case 'blockMath':
                return (string) ($attrs['latex'] ?? '');
            case 'image':
                return $named('Picture', $attrs['alt'] ?? '');
            case 'video':
                return $named('Video', $attrs['title'] ?? '');
            case 'carousel':
                return implode("\n", array_map(fn (array $one) => $this->blockToMarkdown($one), $content));
            case YouTube::NODE:
                $video = (string) ($attrs['video'] ?? '');

                return $video === '' ? '' : trim((trim((string) ($attrs['caption'] ?? '')) ?: 'YouTube').' ('.YouTube::url($video, is_numeric($attrs['start'] ?? null) ? (int) $attrs['start'] : null).')');
            default:
                return null;
        }
    }

    /**
     * A YouTube player as its link on a line of its own; with a caption, as
     * a picture of the link with the caption as its words (MarkdownToTiptap
     * reads both back). Portable, as its thumbnail linked to the video, and
     * under it the link in words.
     *
     * @param  array<string, mixed>  $attrs
     */
    private function youtube(array $attrs): string
    {
        $video = (string) ($attrs['video'] ?? '');

        // One still asking for its link (/youtube) is nothing yet
        if ($video === '') {
            return '';
        }

        $start = is_numeric($attrs['start'] ?? null) ? (int) $attrs['start'] : null;
        $url = YouTube::url($video, $start);
        $caption = trim(str_replace("\n", ' ', (string) ($attrs['caption'] ?? '')));
        $label = str_replace(['[', ']'], ['\\[', '\\]'], $caption);

        if ($this->portable) {
            $name = $label !== '' ? $label : 'Watch on YouTube';

            return '[!['.$name.']('.YouTube::thumbnail($video).')]('.$url.")\n\n[▶ {$name}]({$url})";
        }

        return $caption !== '' ? '!['.$label.']('.$url.')' : $url;
    }

    /**
     * @param  array<int, array<string, mixed>>  $items
     * @param  callable(int, array<string, mixed>): string  $marker
     */
    private function listToMarkdown(array $items, callable $marker): string
    {
        $lines = [];

        foreach ($items as $i => $item) {
            $prefix = $marker($i, $item);
            $children = $item['content'] ?? [];
            $first = array_shift($children);

            $lines[] = $prefix.($first ? $this->blockToMarkdown($first) : '');

            foreach ($children as $child) {
                $lines[] = $this->prefixLines($this->blockToMarkdown($child), str_repeat(' ', strlen($prefix)));
            }
        }

        return implode("\n", $lines);
    }

    /**
     * @param  array<string, mixed>  $block
     */
    private function codeBlockToMarkdown(array $block): string
    {
        $language = $block['attrs']['language'] ?? '';
        $language = $language === 'plaintext' ? '' : $language;
        $code = implode('', array_map(fn (array $node) => $node['text'] ?? '', $block['content'] ?? []));

        return '```'.$language."\n".$code."\n```";
    }

    /**
     * @param  array<int, array<string, mixed>>  $rows
     */
    private function tableToMarkdown(array $rows): string
    {
        $lines = [];

        foreach ($rows as $index => $row) {
            $cells = array_map(function (array $cell) {
                $text = implode(' ', array_map(
                    fn (array $block) => $this->inlineToMarkdown($block['content'] ?? []),
                    $cell['content'] ?? [],
                ));

                return str_replace(['|', "\n"], ['\|', ' '], $text);
            }, $row['content'] ?? []);

            $lines[] = '| '.implode(' | ', $cells).' |';

            // GFM needs a header separator after the first row
            if ($index === 0) {
                $lines[] = '|'.str_repeat(' --- |', max(count($cells), 1));
            }
        }

        return implode("\n", $lines);
    }

    /**
     * @param  array<int, array<string, mixed>>  $nodes
     */
    private function inlineToMarkdown(array $nodes): string
    {
        $out = '';

        foreach ($nodes as $node) {
            if (($node['type'] ?? '') === 'hardBreak') {
                $out .= "\n";

                continue;
            }

            if (($node['type'] ?? '') === 'inlineMath') {
                $out .= $this->plain ? ($node['attrs']['latex'] ?? '') : '$'.($node['attrs']['latex'] ?? '').'$';

                continue;
            }

            if (($node['type'] ?? '') === 'formula') {
                $out .= '{{ '.($node['attrs']['expression'] ?? '').' }}';

                continue;
            }

            if (($node['type'] ?? '') === 'pageLink') {
                $out .= $this->plain
                    ? (trim((string) ($node['attrs']['text'] ?? '')) ?: trim((string) ($node['attrs']['title'] ?? '')))
                    : $this->pageLink($node['attrs'] ?? []);

                continue;
            }

            $text = $node['text'] ?? '';
            $marks = [];
            foreach ($node['marks'] ?? [] as $mark) {
                $marks[$mark['type']] = $mark;
            }

            // The words, and where a link to elsewhere goes after them
            if ($this->plain) {
                $href = (string) ($marks['link']['attrs']['href'] ?? '');
                $out .= preg_match('#^(https?:|mailto:)#i', $href) === 1 && $href !== $text && 'mailto:'.$text !== $href
                    ? "{$text} ({$href})"
                    : $text;

                continue;
            }

            if (isset($marks['code'])) {
                $text = '`'.$text.'`';
            } else {
                if (isset($marks['bold'])) {
                    $text = '**'.$text.'**';
                }
                if (isset($marks['italic'])) {
                    $text = '*'.$text.'*';
                }
                if (isset($marks['strike'])) {
                    $text = '~~'.$text.'~~';
                }
            }

            if (isset($marks['link'])) {
                $text = '['.$text.']('.($marks['link']['attrs']['href'] ?? '').')';
            }

            $out .= $text;
        }

        return $out;
    }

    /**
     * A link to a page, by the page's name: [[Budget]], with the kind said
     * for anything but a note, and the words shown when they are its own.
     * "target" is the page's ref_id, given when its name is one of two
     * (PageLinks::named): then the name is what is shown.
     *
     * @param  array<string, mixed>  $attrs
     */
    private function pageLink(array $attrs): string
    {
        $plain = fn (mixed $words) => trim(str_replace(['[', ']', '|', "\n"], ' ', (string) $words));

        $title = $plain($attrs['title'] ?? '');
        $text = $plain($attrs['text'] ?? '');
        $target = $plain($attrs['target'] ?? '') ?: $title;
        $kind = in_array($attrs['kind'] ?? '', ['board', 'table', 'trip'], true) ? $attrs['kind'].':' : '';

        if ($text === '' && $target !== $title) {
            $text = $title;
        }

        return '[['.$kind.$target.($text !== '' ? '|'.$text : '').']]';
    }

    /**
     * A callout as a quote whose first line starts with its icon: "> 💡 …".
     *
     * @param  array<int, array<string, mixed>>  $content
     */
    private function portableCallout(string $icon, array $content): string
    {
        $body = $this->blocksToMarkdown($content);
        $icon = trim($icon);

        // Beside the first words when it opens with some, else on a line of its own
        $text = match (true) {
            $icon === '' => $body,
            ($content[0]['type'] ?? '') === 'paragraph' && $body !== '' => $icon.' '.$body,
            default => $icon."\n\n".$body,
        };

        return $this->prefixLines(rtrim($text), '> ');
    }

    /**
     * A reveal as HTML's own fold, which GitHub, VS Code and Obsidian open
     * and close: its line the summary, a blank line, then what it hides.
     *
     * @param  array<int, array<string, mixed>>  $content
     */
    private function portableReveal(string $title, array $content): string
    {
        $summary = htmlspecialchars($title === '' ? 'Answer' : $title, ENT_QUOTES | ENT_HTML5);

        return '<details><summary>'.$summary."</summary>\n\n".$this->blocksToMarkdown($content)."\n\n</details>";
    }

    /**
     * A video as a viewer outside Zyrenn shows it: a player where HTML video
     * is drawn (VS Code, Obsidian, a browser), and under it a plain link to
     * the file, for one that leaves the player out (GitHub).
     */
    private static function portableVideo(string $src, ?string $title): string
    {
        $name = $title !== null && $title !== '' ? $title : 'Video';
        $label = str_replace(['[', ']'], ['\\[', '\\]'], $name);

        return '<video src="'.htmlspecialchars($src, ENT_QUOTES | ENT_HTML5).'" controls'
            .' title="'.htmlspecialchars($name, ENT_QUOTES | ENT_HTML5).'"></video>'
            ."\n\n[▶ {$label}]({$src})";
    }

    private function prefixLines(string $text, string $prefix): string
    {
        return implode("\n", array_map(
            fn (string $line) => $line === '' ? rtrim($prefix) : $prefix.$line,
            explode("\n", $text),
        ));
    }
}
