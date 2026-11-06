<?php

namespace App\Support\Note;

/**
 * A ```toc block: the note's headings, listed live. The note keeps only which
 * levels to show ("levels: 1-3"), never the headings, so nothing written can
 * go stale; each place that shows it works them out from the note as it is.
 * A code block underneath, so an editor older than the block shows its one
 * line as code and loses nothing (see TiptapEditor's guardUnknown).
 *
 * What leaves the app has no block to draw it, so expand() writes it out as a
 * list: the Markdown files' with links to their headings, the text file's in
 * plain words. Kept in both: features/notes/lib/toc.ts draws it in the editor.
 */
final class NoteToc
{
    public const LANGUAGE = 'toc';

    /** Shown when the block doesn't say, or says nothing it can use. */
    public const DEFAULT_LEVELS = [1, 2, 3];

    /**
     * Which levels of heading a block's text asks for, lowest first:
     * "levels: 1-3", "levels: 1,3" or "levels: 2, 4-6".
     *
     * @return list<int>
     */
    public static function levels(string $source): array
    {
        if (preg_match('/^\s*levels\s*:\s*(.*?)\s*$/mi', $source, $line) !== 1) {
            return self::DEFAULT_LEVELS;
        }

        $levels = [];

        foreach (preg_split('/[\s,]+/', $line[1], flags: PREG_SPLIT_NO_EMPTY) ?: [] as $part) {
            if (preg_match('/^([1-6])(?:-([1-6]))?$/', $part, $found) === 1) {
                array_push($levels, ...range((int) $found[1], (int) ($found[2] ?? $found[1])));
            }
        }

        $levels = array_values(array_unique($levels));
        sort($levels);

        return $levels ?: self::DEFAULT_LEVELS;
    }

    /**
     * The document with each ```toc block written out as the list it shows,
     * and left out when it would show nothing. Asked of a document whose
     * values and page links are already words, so the list says what the
     * headings say.
     *
     * @param  array<string, mixed>  $doc
     * @param  bool  $links  each item a link to its heading, as Markdown viewers name them
     * @return array<string, mixed>
     */
    public static function expand(array $doc, bool $links = true): array
    {
        return self::writtenOut($doc, self::headings($doc), $links);
    }

    /**
     * The address a Markdown viewer gives a heading, GitHub's way: lower case,
     * marks gone, spaces as dashes, Thai and other letters kept. A second
     * heading of the same words is numbered by headings().
     */
    public static function slug(string $words): string
    {
        $kept = (string) preg_replace('/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/u', '', mb_strtolower(trim($words)));

        return str_replace(' ', '-', $kept);
    }

    /**
     * Every heading with words, in order. One inside a reveal counts towards
     * the numbering, as a viewer's does, but is not offered: it is kept out of
     * sight until asked for, and its words may be the answer.
     *
     * @param  array<string, mixed>  $doc
     * @return list<array{level: int, words: string, slug: string, listed: bool}>
     */
    private static function headings(array $doc): array
    {
        $found = [];
        $used = [];

        $walk = function (array $node, bool $listed) use (&$walk, &$found, &$used): void {
            foreach ($node['content'] ?? [] as $child) {
                if (! is_array($child)) {
                    continue;
                }

                if (($child['type'] ?? '') === 'heading') {
                    $words = trim(self::words($child));

                    if ($words === '') {
                        continue;
                    }

                    $slug = self::slug($words);
                    $seen = $used[$slug] ?? 0;
                    $used[$slug] = $seen + 1;

                    $found[] = [
                        'level' => (int) ($child['attrs']['level'] ?? 1),
                        'words' => $words,
                        'slug' => $seen === 0 ? $slug : $slug.'-'.$seen,
                        'listed' => $listed,
                    ];

                    continue;
                }

                $walk($child, $listed && ($child['type'] ?? '') !== 'reveal');
            }
        };

        $walk($doc, true);

        return $found;
    }

    /**
     * @param  array<string, mixed>  $node
     * @param  list<array{level: int, words: string, slug: string, listed: bool}>  $headings
     * @return array<string, mixed>
     */
    private static function writtenOut(array $node, array $headings, bool $links): array
    {
        if (! isset($node['content']) || ! is_array($node['content'])) {
            return $node;
        }

        $content = [];

        foreach ($node['content'] as $child) {
            if (! is_array($child)) {
                continue;
            }

            if (($child['type'] ?? '') === 'codeBlock' && ($child['attrs']['language'] ?? null) === self::LANGUAGE) {
                array_push($content, ...self::listFor(self::source($child), $headings, $links));
            } else {
                $content[] = self::writtenOut($child, $headings, $links);
            }
        }

        $node['content'] = $content;

        return $node;
    }

    /**
     * The block's list, or nothing when no heading is at its levels.
     *
     * @param  list<array{level: int, words: string, slug: string, listed: bool}>  $headings
     * @return list<array<string, mixed>>
     */
    private static function listFor(string $source, array $headings, bool $links): array
    {
        $levels = self::levels($source);
        $shown = [];
        $open = [];

        foreach ($headings as $heading) {
            if (! $heading['listed'] || ! in_array($heading['level'], $levels, true)) {
                continue;
            }

            // Under the nearest bigger heading shown before it
            while ($open !== [] && end($open) >= $heading['level']) {
                array_pop($open);
            }

            $shown[] = [...$heading, 'depth' => count($open)];
            $open[] = $heading['level'];
        }

        return $shown === [] ? [] : [self::bullets($shown, $links)];
    }

    /**
     * Headings as a list, each with those deeper than it nested under it.
     *
     * @param  non-empty-list<array{level: int, words: string, slug: string, listed: bool, depth: int}>  $entries
     * @return array<string, mixed>
     */
    private static function bullets(array $entries, bool $links): array
    {
        $base = $entries[0]['depth'];
        $items = [];

        foreach ($entries as $at => $entry) {
            if ($entry['depth'] !== $base) {
                continue;
            }

            $under = [];

            foreach (array_slice($entries, $at + 1) as $next) {
                if ($next['depth'] <= $base) {
                    break;
                }

                $under[] = $next;
            }

            $items[] = ['type' => 'listItem', 'content' => array_filter([
                ['type' => 'paragraph', 'content' => [self::item($entry, $links)]],
                $under === [] ? null : self::bullets($under, $links),
            ])];
        }

        return ['type' => 'bulletList', 'content' => $items];
    }

    /**
     * @param  array{words: string, slug: string}  $entry
     * @return array<string, mixed>
     */
    private static function item(array $entry, bool $links): array
    {
        // Heading words with no address to go to stay words
        return $links && $entry['slug'] !== ''
            ? ['type' => 'text', 'text' => trim(str_replace(['[', ']'], ' ', $entry['words'])), 'marks' => [['type' => 'link', 'attrs' => ['href' => '#'.$entry['slug']]]]]
            : ['type' => 'text', 'text' => $entry['words']];
    }

    /**
     * What a heading says, its parts run together as they read.
     *
     * @param  array<string, mixed>  $node
     */
    private static function words(array $node): string
    {
        $attrs = $node['attrs'] ?? [];

        return match ($node['type'] ?? '') {
            'text' => (string) ($node['text'] ?? ''),
            'hardBreak' => ' ',
            'inlineMath' => (string) ($attrs['latex'] ?? ''),
            'formula' => '{{ '.($attrs['expression'] ?? '').' }}',
            PageLinks::NODE => (string) (($attrs['text'] ?? '') ?: ($attrs['title'] ?? '')),
            default => implode('', array_map(fn ($child) => is_array($child) ? self::words($child) : '', $node['content'] ?? [])),
        };
    }

    /**
     * The words a code block holds.
     *
     * @param  array<string, mixed>  $node
     */
    private static function source(array $node): string
    {
        return implode('', array_map(fn ($child) => is_array($child) ? (string) ($child['text'] ?? '') : '', $node['content'] ?? []));
    }
}
