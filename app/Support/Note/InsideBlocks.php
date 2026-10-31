<?php

namespace App\Support\Note;

use App\Support\Markdown\TiptapMarkdown;
use Closure;
use Illuminate\Support\Str;

/**
 * Changes made inside one block, so a caller sends the part that changes
 * rather than the whole block (#116): a table's rows and cells, and words
 * found in a block. Each takes the block and gives it back changed;
 * NoteBlocks::apply() puts it in the note.
 *
 * A row is named by its first cell's words or its number (1 is the first
 * row, the header when there is one); a column by its header's words or its
 * number.
 */
final class InsideBlocks
{
    public const TABLE_OPS = ['replace_row', 'insert_row', 'delete_row', 'replace_cell'];

    /**
     * A table with a row replaced, put in or taken out, or one cell changed.
     *
     * @param  array<string, mixed>  $table
     * @param  array<string, mixed>  $operation
     * @param  Closure(string): NoteBlockProblem  $problem
     * @return array<string, mixed>
     */
    public static function table(array $table, array $operation, Closure $problem): array
    {
        if (($table['type'] ?? '') !== 'table') {
            throw $problem('the block is not a table. Its rows and cells are changed by the table\'s id.');
        }

        $rows = array_values(array_filter($table['content'] ?? [], 'is_array'));
        $columns = max(array_map(fn (array $row) => count($row['content'] ?? []), $rows) ?: [0]);
        $op = (string) $operation['op'];

        if ($op === 'replace_cell') {
            $at = self::rowAt($rows, $operation['row'] ?? null, $problem);
            $column = self::columnAt($rows, $operation['column'] ?? null, $columns, $problem);
            $cell = $rows[$at]['content'][$column];
            $made = self::cells((string) ($operation['markdown'] ?? ''), 1, $problem)[0];
            // Its own kind (header or not), size and settings; only what it holds changes
            $rows[$at]['content'][$column] = [...$cell, 'content' => $made['content']];
        } elseif ($op === 'delete_row') {
            array_splice($rows, self::rowAt($rows, $operation['row'] ?? null, $problem), 1);

            if ($rows === []) {
                throw $problem('that is its only row: delete the table instead.');
            }
        } else {
            $cells = self::cells((string) ($operation['markdown'] ?? ''), $columns, $problem);

            if ($op === 'replace_row') {
                $at = self::rowAt($rows, $operation['row'] ?? null, $problem);
                $rows[$at] = self::rowLike($rows[$at], $cells);
            } else {
                $side = isset($operation['after']) ? 'after' : (isset($operation['before']) ? 'before' : null);
                $at = $side === null ? count($rows) : self::rowAt($rows, $operation[$side], $problem) + ($side === 'after' ? 1 : 0);
                // Like a row of the table's body, never another header
                $like = $rows[min(max($at, 1), count($rows) - 1)] ?? $rows[0];
                array_splice($rows, $at, 0, [self::rowLike($like, $cells, body: $at > 0)]);
            }
        }

        return [...$table, 'content' => $rows];
    }

    /**
     * The block with words in it written differently: "find" must be in it
     * once, inside one paragraph (or heading, cell, code block...), and is
     * replaced by "with", as plain words in the marks the first of them had.
     *
     * @param  array<string, mixed>  $block
     * @param  Closure(string): NoteBlockProblem  $problem
     * @return array<string, mixed>
     */
    public static function replaceText(array $block, string $find, string $with, Closure $problem): array
    {
        if ($find === '') {
            throw $problem('say what to find ("find").');
        }

        $found = 0;
        $count = function (array $node) use (&$count, &$found, $find): void {
            if (self::holdsText($node)) {
                foreach (self::runs($node) as $run) {
                    $found += substr_count($run['text'], $find);
                }

                return;
            }

            foreach ($node['content'] ?? [] as $child) {
                if (is_array($child)) {
                    $count($child);
                }
            }
        };
        $count($block);

        if ($found !== 1) {
            throw $problem($found === 0
                ? "\"{$find}\" is not in the block, as written (Markdown marks like ** are not part of the words)."
                : "\"{$find}\" is in the block {$found} times: give more of the words round the one to change.");
        }

        return self::replacedIn($block, $find, $with);
    }

    /**
     * The row at a "row": its number, or the words of its first cell.
     *
     * @param  list<array<string, mixed>>  $rows
     * @param  Closure(string): NoteBlockProblem  $problem
     */
    private static function rowAt(array $rows, mixed $row, Closure $problem): int
    {
        if ($row === null || $row === '') {
            throw $problem('say which row ("row"): the words of its first cell, or its number (1 is the first row).');
        }

        $named = trim((string) $row);
        $firsts = array_map(fn (array $one) => trim(self::plain($one['content'][0] ?? [])), $rows);
        $matches = array_keys(array_filter($firsts, fn (string $first) => mb_strtolower($first) === mb_strtolower($named)));

        if (count($matches) === 1) {
            return $matches[0];
        }

        if (count($matches) > 1) {
            throw $problem(count($matches)." rows start with \"{$named}\" (rows ".implode(', ', array_map(fn ($at) => $at + 1, $matches)).'): name it by its number.');
        }

        if (ctype_digit($named) && (int) $named >= 1 && (int) $named <= count($rows)) {
            return (int) $named - 1;
        }

        $known = implode(', ', array_map(fn ($first, $at) => ($at + 1).' "'.Str::limit($first, 30).'"', array_slice($firsts, 0, 12), array_keys(array_slice($firsts, 0, 12))));

        throw $problem("no row starts with \"{$named}\", and the table has ".count($rows)." rows: {$known}".(count($firsts) > 12 ? ', ...' : '').'.');
    }

    /**
     * The column at a "column": its number, or its header's words.
     *
     * @param  list<array<string, mixed>>  $rows
     * @param  Closure(string): NoteBlockProblem  $problem
     */
    private static function columnAt(array $rows, mixed $column, int $columns, Closure $problem): int
    {
        if ($column === null || $column === '') {
            throw $problem('say which column ("column"): its header\'s words, or its number (1 is the first).');
        }

        $named = trim((string) $column);
        $headers = array_map(fn (array $cell) => trim(self::plain($cell)), $rows[0]['content'] ?? []);

        foreach ($headers as $at => $header) {
            if (mb_strtolower($header) === mb_strtolower($named)) {
                return $at;
            }
        }

        if (ctype_digit($named) && (int) $named >= 1 && (int) $named <= $columns) {
            return (int) $named - 1;
        }

        throw $problem("no column \"{$named}\": the table's columns are ".implode(', ', array_map(fn ($header, $at) => ($at + 1).' "'.$header.'"', $headers, array_keys($headers))).'.');
    }

    /**
     * Cells from a row written as Markdown ("| Tea | 40 |"), as many as the
     * table has columns: fewer are filled out empty, more are refused.
     *
     * @param  Closure(string): NoteBlockProblem  $problem
     * @return list<array<string, mixed>>
     */
    private static function cells(string $markdown, int $columns, Closure $problem): array
    {
        $line = trim(str_replace(["\r\n", "\n"], ' ', $markdown));

        if ($columns === 1 && ! str_starts_with($line, '|')) {
            $line = '| '.str_replace('|', '\\|', $line).' |';
        }

        $line = '|'.trim($line, '|').'|';
        $given = count(preg_split('/(?<!\\\\)\|/', trim($line, '|')) ?: []);

        if ($given > max($columns, 1)) {
            throw $problem("the row has {$given} cells, and the table {$columns} columns.");
        }

        $line .= str_repeat(' |', max($columns, 1) - $given);
        $parsed = TiptapMarkdown::toDoc('|'.str_repeat(' |', max($columns, 1))."\n|".str_repeat('---|', max($columns, 1))."\n".$line);
        $row = $parsed['content'][0]['content'][1]['content'] ?? null;

        if (! is_array($row)) {
            throw $problem('write the row as one line of Markdown table cells, like "| Tea | 40 |".');
        }

        return array_values(array_map(fn (array $cell) => [...$cell, 'content' => array_values(array_filter($cell['content'] ?? [], 'is_array')) ?: [['type' => 'paragraph']]], $row));
    }

    /**
     * A row holding these cells, each of the kind and settings of the cell in
     * its place in $like -- a body row's, when it goes in the body.
     *
     * @param  array<string, mixed>  $like
     * @param  list<array<string, mixed>>  $cells
     * @return array<string, mixed>
     */
    private static function rowLike(array $like, array $cells, bool $body = false): array
    {
        $shaped = [];

        foreach ($cells as $at => $cell) {
            $was = $like['content'][$at] ?? ['type' => 'tableCell'];
            $type = $body && ($was['type'] ?? '') === 'tableHeader' ? 'tableCell' : ($was['type'] ?? 'tableCell');
            $shaped[] = array_filter(['type' => $type, 'attrs' => $was['attrs'] ?? null, 'content' => $cell['content']], fn ($value) => $value !== null);
        }

        return [...$like, 'content' => $shaped];
    }

    /**
     * Whether a node holds words itself (a paragraph, heading, code block):
     * where a "find" is looked for, never across two of them.
     *
     * @param  array<string, mixed>  $node
     */
    private static function holdsText(array $node): bool
    {
        foreach ($node['content'] ?? [] as $child) {
            if (is_array($child) && ($child['type'] ?? '') === 'text') {
                return true;
            }
        }

        return false;
    }

    /**
     * A node's words, run by run: the text nodes next to each other, broken
     * where something else (a link to a page, a line break) sits between.
     *
     * @param  array<string, mixed>  $node
     * @return list<array{text: string, from: int, to: int}> from/to: indexes of its first and last text node
     */
    private static function runs(array $node): array
    {
        $runs = [];
        $run = null;

        foreach ($node['content'] ?? [] as $at => $child) {
            if (is_array($child) && ($child['type'] ?? '') === 'text') {
                $run ??= ['text' => '', 'from' => $at, 'to' => $at];
                $run['text'] .= (string) ($child['text'] ?? '');
                $run['to'] = $at;

                continue;
            }

            if ($run !== null) {
                $runs[] = $run;
                $run = null;
            }
        }

        if ($run !== null) {
            $runs[] = $run;
        }

        return $runs;
    }

    /**
     * The node with the one "find" in it replaced.
     *
     * @param  array<string, mixed>  $node
     * @return array<string, mixed>
     */
    private static function replacedIn(array $node, string $find, string $with): array
    {
        if (! self::holdsText($node)) {
            foreach ($node['content'] ?? [] as $at => $child) {
                if (is_array($child) && str_contains(json_encode($child) ?: '', '"text"')) {
                    $changed = self::replacedIn($child, $find, $with);

                    if ($changed !== $child) {
                        $node['content'][$at] = $changed;

                        return $node;
                    }
                }
            }

            return $node;
        }

        foreach (self::runs($node) as $run) {
            $start = strpos($run['text'], $find);

            if ($start === false) {
                continue;
            }

            $end = $start + strlen($find);
            $content = $node['content'];
            $offset = 0;
            $first = null;

            for ($at = $run['from']; $at <= $run['to']; $at++) {
                $text = (string) $content[$at]['text'];
                $from = $offset;
                $to = $offset + strlen($text);
                $offset = $to;

                // Untouched by the words found
                if ($to <= $start || $from >= $end) {
                    continue;
                }

                $before = substr($text, 0, max(0, $start - $from));
                $after = substr($text, max(0, $end - $from));

                if ($first === null) {
                    // The words go in where they began, in that text's marks
                    $first = $at;
                    $content[$at]['text'] = $before.$with.($to >= $end ? $after : '');
                } else {
                    $content[$at]['text'] = $to >= $end ? $after : '';
                }
            }

            // A text node is never empty
            $node['content'] = array_values(array_filter($content, fn ($child) => ! is_array($child) || ($child['type'] ?? '') !== 'text' || ($child['text'] ?? '') !== ''));

            return $node;
        }

        return $node;
    }

    /**
     * @param  array<string, mixed>  $node
     */
    private static function plain(array $node): string
    {
        if (($node['type'] ?? '') === 'text') {
            return (string) ($node['text'] ?? '');
        }

        return implode(' ', array_map(fn ($child) => is_array($child) ? self::plain($child) : '', $node['content'] ?? []));
    }
}
