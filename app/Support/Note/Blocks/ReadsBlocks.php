<?php

namespace App\Support\Note\Blocks;

use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\NoteBlockProblem;
use App\Support\Note\SyncedBlocks;
use Illuminate\Support\Str;

/**
 * NoteBlocks: a note read in parts -- its outline, the blocks that say some
 * words, blocks by id, a section under a heading -- each block as Markdown.
 */
trait ReadsBlocks
{
    /**
     * The note's top-level blocks, each as its id, kind and first words.
     *
     * @param  array<string, mixed>|null  $doc
     * @return list<array<string, mixed>>
     */
    public static function outline(?array $doc): array
    {
        return array_map(
            fn (array $block) => array_filter([
                'id' => self::idOf($block),
                'type' => self::kindOf($block),
                'text' => Str::limit(self::text($block), 80),
                'items' => isset(self::LISTS[$block['type'] ?? '']) ? count($block['content'] ?? []) : null,
                // Words shown in several notes: where they are read and changed
                'ref_id' => ($block['type'] ?? '') === SyncedBlocks::NODE ? ($block['attrs']['ref'] ?? null) : null,
                'hidden_in_pdf' => self::hiddenInPdf($block) ?: null,
            ], fn ($value) => $value !== null && $value !== ''),
            self::blocks($doc),
        );
    }

    /**
     * The blocks holding these words (any case), each as its id, kind and the
     * words round them: the innermost block with an id, and "in" the top
     * block it is part of -- a list, a table, with "row" the table's row.
     *
     * @param  array<string, mixed>|null  $doc
     * @return list<array<string, mixed>>
     */
    public static function found(?array $doc, string $words, int $most = 20): array
    {
        $words = mb_strtolower(trim($words));
        $found = [];

        // Told by the innermost block with an id that holds them
        $look = function (array $node, ?string $top, ?int $row) use (&$look, &$found, $words, $most): bool {
            if (count($found) >= $most || ! str_contains(mb_strtolower(self::text($node)), $words)) {
                return false;
            }

            $inside = false;

            foreach (array_values(array_filter($node['content'] ?? [], 'is_array')) as $at => $child) {
                // A list item is told itself, as edit-note names it, unless a list in it holds them
                if (self::isItem($node) && ! isset(self::LISTS[$child['type'] ?? ''])) {
                    continue;
                }

                $inside = $look($child, $top ?? self::idOf($node), ($node['type'] ?? '') === 'table' ? $at + 1 : $row) || $inside;
            }

            $id = self::idOf($node);

            if ($inside || $id === null) {
                return $inside;
            }

            $text = self::text($node);
            $at = (int) mb_strpos(mb_strtolower($text), $words);
            $found[] = array_filter([
                'id' => $id,
                'type' => self::kindOf($node),
                'text' => ($at > 40 ? '…' : '').mb_substr($text, max(0, $at - 40), min($at, 40) + mb_strlen($words) + 40).(mb_strlen($text) > $at + mb_strlen($words) + 40 ? '…' : ''),
                'in' => $top,
                'row' => $row,
            ], fn ($value) => $value !== null);

            return true;
        };

        foreach (self::blocks($doc) as $block) {
            $look($block, null, null);
        }

        return $found;
    }

    /**
     * Blocks as Markdown, each under its id. A list also gives each of its
     * items, so one bullet can be changed on its own.
     *
     * @param  list<array<string, mixed>>  $blocks
     * @return list<array<string, mixed>>
     */
    public static function present(array $blocks): array
    {
        return array_map(function (array $block) {
            $shown = ['id' => self::idOf($block), 'type' => self::kindOf($block), 'markdown' => self::markdown($block)];

            if (self::hiddenInPdf($block)) {
                $shown['hidden_in_pdf'] = true;
            }

            if (isset(self::LISTS[$block['type'] ?? ''])) {
                $shown['items'] = array_map(
                    fn (array $item) => ['id' => self::idOf($item), 'markdown' => self::markdown($item)],
                    array_values(array_filter($block['content'] ?? [], 'is_array')),
                );
            }

            return $shown;
        }, $blocks);
    }

    /**
     * The blocks with these ids, at any depth, in the order asked for.
     *
     * @param  array<string, mixed>|null  $doc
     * @param  list<string>  $ids
     * @return list<array<string, mixed>>
     *
     * @throws NoteBlockProblem when one isn't in the note
     */
    public static function find(?array $doc, array $ids): array
    {
        return array_map(function (string $id) use ($doc) {
            $path = self::pathTo($doc ?? [], $id) ?? throw NoteBlockProblem::missing($id);

            return self::nodeAt($doc ?? [], $path);
        }, $ids);
    }

    /**
     * A section: the heading with this text (any case) and every block after
     * it up to the next heading as big or bigger.
     *
     * @param  array<string, mixed>|null  $doc
     * @return list<array<string, mixed>>
     *
     * @throws NoteBlockProblem when there is no such heading
     */
    public static function section(?array $doc, string $heading): array
    {
        $blocks = self::blocks($doc);
        $wanted = mb_strtolower(trim($heading));

        foreach ($blocks as $at => $block) {
            if (($block['type'] ?? '') !== 'heading' || mb_strtolower(trim(self::text($block))) !== $wanted) {
                continue;
            }

            $level = (int) ($block['attrs']['level'] ?? 1);
            $section = [$block];

            foreach (array_slice($blocks, $at + 1) as $next) {
                if (($next['type'] ?? '') === 'heading' && (int) ($next['attrs']['level'] ?? 1) <= $level) {
                    break;
                }

                $section[] = $next;
            }

            return $section;
        }

        throw new NoteBlockProblem("There is no heading \"{$heading}\" in this note. get-note without a section lists its blocks.");
    }

    /**
     * A block as Markdown. A list item on its own is written as a one-item list.
     *
     * @param  array<string, mixed>  $block
     */
    public static function markdown(array $block): string
    {
        $alone = match ($block['type'] ?? '') {
            'listItem' => ['type' => 'bulletList', 'content' => [$block]],
            'taskItem' => ['type' => 'taskList', 'content' => [$block]],
            default => $block,
        };

        return rtrim(TiptapMarkdown::toMarkdown(['type' => 'doc', 'content' => [$alone]]), "\n");
    }
}
