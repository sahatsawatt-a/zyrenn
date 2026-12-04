<?php

namespace App\Support\Note;

use App\Models\Owner;
use App\Models\Table\Table;
use App\Models\Table\TableColumn;
use App\Models\User;
use App\Support\Lines;
use App\Support\Table\TableFormats;
use App\Support\Table\TableStorage;

/**
 * A table shown in a note (#82): a ```table fence of "key: value" lines
 * naming one of the note's owner's Tables, and which of its columns, in what
 * order and how many rows. The note keeps only that; the rows are read when
 * it is shown, so it shows the table as it is now. Read here for the page
 * (TableViewController) and for the Markdown export (NoteExport).
 *
 *     table: Thai speech: models      its title, as [[table:...]] finds it, or its ref_id
 *     view: chart                     table, gallery, board, calendar, chart or map
 *     columns: Model, Thai errors %   labels, in order; left out, every column
 *     sort: -Speed x real time        a label; "-" first for largest first
 *     rows: 20                        how many; at most MOST_ROWS
 *
 * and for the views, each a label: title (a card's name), picture (a link to
 * a picture), group (the board's columns), date (the calendar's), place (the
 * map's), x (along a chart's bottom), y (up its side: one or more), chart
 * (bar, line or pie) and sum (sum, avg or count, for rows that share an x).
 *
 * @phpstan-type Spec array{table: string, view: string, columns: list<string>, sort: string, rows: int|null, uses: array<string, string>, y: list<string>, chart: string, sum: string}
 * @phpstan-type Column array<string, mixed>
 * @phpstan-type View array{title: string, ref_id: string, view: string, columns: list<Column>, shown: int, all: list<array{name: string, label: string, type: string}>, uses: array<string, string>, y: list<string>, chart: string, sum: string, formats: list<array<string, string>>, rows: list<array<string, mixed>>, total: int}
 */
final class NoteTables
{
    public const LANGUAGE = 'table';

    public const VIEWS = ['table', 'gallery', 'board', 'calendar', 'chart', 'map'];

    /** The columns a view is drawn by, each named by one label. */
    public const USES = ['title', 'picture', 'group', 'date', 'place', 'x'];

    /** How many rows a view shows unless told: a table or a gallery a page; the rest all of it. */
    private const ROWS = ['table' => 20, 'gallery' => 24];

    public const MOST_ROWS = 500;

    /** Sorted among at most this many; a longer table is shown from its first rows. */
    private const MOST_READ = 2000;

    /**
     * What a fence asks for.
     *
     * @return Spec
     */
    public static function parse(string $source): array
    {
        $said = [];

        foreach (Lines::of($source) as $line) {
            if (preg_match('/^\s*(table|view|columns|sort|rows|title|picture|group|date|place|x|y|chart|sum)\s*:\s*(.*?)\s*$/i', $line, $m) === 1) {
                $said[strtolower($m[1])] = $m[2];
            }
        }

        $list = fn (string $key) => array_values(array_filter(array_map('trim', explode(',', $said[$key] ?? '')), fn (string $label) => $label !== ''));
        $view = in_array(strtolower($said['view'] ?? ''), self::VIEWS, true) ? strtolower($said['view']) : 'table';

        return [
            'table' => $said['table'] ?? '',
            'view' => $view,
            'columns' => $list('columns'),
            'sort' => $said['sort'] ?? '',
            'rows' => isset($said['rows']) && (int) $said['rows'] > 0 ? min(self::MOST_ROWS, (int) $said['rows']) : null,
            'uses' => array_filter(array_intersect_key($said, array_flip(self::USES)), fn (string $label) => $label !== ''),
            'y' => $list('y'),
            'chart' => in_array($said['chart'] ?? '', ['bar', 'line', 'pie'], true) ? $said['chart'] : 'bar',
            'sum' => in_array($said['sum'] ?? '', ['sum', 'avg', 'count'], true) ? $said['sum'] : 'sum',
        ];
    }

    /**
     * The table a fence names, among `$owner`'s, as `$user` may see it: its
     * columns and its rows, sorted and cut to length -- or, as a string, why
     * it can't be shown.
     *
     * @param  Spec  $spec
     * @return View|string
     */
    public static function view(Owner $owner, User $user, array $spec): array|string
    {
        if ($spec['table'] === '') {
            return 'Choose a table to show it here.';
        }

        $table = PageLinks::find($owner, $spec['table'], 'table');

        if (! $table instanceof Table || $user->cannot('view', $table)) {
            return 'There is no table called "'.$spec['table'].'" here.';
        }

        $all = $table->columns->filter(fn (TableColumn $column) => ! $column->is_primary)->values();
        $columns = [];

        foreach ($spec['columns'] ?: $all->pluck('label')->all() as $named) {
            $column = self::column($all, $named);

            if ($column === null) {
                return '"'.$table->title.'" has no column called "'.$named.'": it has '.$all->pluck('label')->implode(', ').'.';
            }

            $columns[] = $column;
        }

        // The columns the view is drawn by, read beside the ones shown
        $uses = [];
        $ys = [];
        $read = $columns;

        foreach ([...array_map(fn (string $use) => [$use, $spec['uses'][$use]], array_keys($spec['uses'])), ...array_map(fn (string $label) => ['y', $label], $spec['y'])] as [$use, $label]) {
            $column = self::column($all, $label);

            if ($column === null) {
                return '"'.$table->title.'" has no column called "'.$label.'" for its '.$use.'.';
            }

            if ($use === 'y') {
                $ys[] = $column->name;
            } else {
                $uses[$use] = $column->name;
            }

            if (! in_array($column, $read, true)) {
                $read[] = $column;
            }
        }

        $sortBy = $spec['sort'] === '' ? null : self::column($all, ltrim($spec['sort'], '-'));

        if ($spec['sort'] !== '' && $sortBy === null) {
            return '"'.$table->title.'" has no column called "'.ltrim($spec['sort'], '-').'" to sort by.';
        }

        if ($sortBy !== null && ! in_array($sortBy, $read, true)) {
            $read[] = $sortBy;
        }

        // Its colour rules come along, with whatever columns they read: those
        // are in the rows but not among the columns the view draws
        $formats = TableFormats::of($table);
        $readNames = array_map(fn (TableColumn $column) => $column->name, $read);
        $page = TableStorage::page($table, self::MOST_READ, 0, null, [...$readNames, ...TableFormats::columnsOf($formats)]);
        $rows = $page['rows'];

        if ($sortBy !== null) {
            $down = str_starts_with($spec['sort'], '-');
            usort($rows, fn (array $a, array $b) => self::compare($a[$sortBy->name] ?? null, $b[$sortBy->name] ?? null, $down));
        }

        $names = [...$readNames, ...TableFormats::columnsOf($formats)];

        return [
            'title' => $table->title,
            'ref_id' => $table->ref_id,
            'view' => $spec['view'],
            // Those shown first, then any only the view is drawn by -- each as
            // the Tables grid reads it, so the same views draw both
            'columns' => array_map(fn (TableColumn $column) => $column->toGrid(), $read),
            'shown' => count($columns),
            // Every column, for the block's own choices
            'all' => array_values($all->map(fn (TableColumn $column) => ['name' => $column->name, 'label' => $column->label, 'type' => $column->type])->all()),
            'uses' => $uses,
            'y' => $ys,
            'chart' => $spec['chart'],
            'sum' => $spec['sum'],
            'formats' => $formats,
            'rows' => array_map(fn (array $row) => array_intersect_key($row, array_flip(['id', ...$names])),
                array_slice($rows, 0, $spec['rows'] ?? self::ROWS[$spec['view']] ?? self::MOST_ROWS)),
            'total' => (int) $page['total'],
        ];
    }

    /**
     * The view as a Markdown table, for the export: a heading line naming the
     * table, then its rows as the note showed them.
     *
     * @param  View  $view
     */
    public static function markdown(array $view): string
    {
        $cell = fn (mixed $value) => str_replace(['|', "\n"], ['\|', ' '], self::shown($value));
        $shown = array_slice($view['columns'], 0, $view['shown']);
        $lines = [
            '| '.implode(' | ', array_map(fn (array $column) => $cell($column['label']), $shown)).' |',
            '|'.str_repeat(' --- |', count($shown)),
        ];

        foreach ($view['rows'] as $row) {
            $lines[] = '| '.implode(' | ', array_map(fn (array $column) => $cell($row[$column['name']] ?? ''), $shown)).' |';
        }

        $more = $view['total'] > count($view['rows']) ? ' (the first '.count($view['rows']).' of '.$view['total'].' rows)' : '';

        return '*'.$view['title'].$more.'*'."\n\n".implode("\n", $lines);
    }

    /** A value as words: a list joined, yes or no, a place by its name. */
    private static function shown(mixed $value): string
    {
        return match (true) {
            $value === null => '',
            is_bool($value) => $value ? 'Yes' : 'No',
            is_array($value) && isset($value['label']) => (string) $value['label'],
            is_array($value) && isset($value['error']) => '',
            is_array($value) => implode(', ', array_map(fn ($each) => is_scalar($each) ? (string) $each : '', $value)),
            default => (string) $value,
        };
    }

    /**
     * A column by its label, or its name, whatever the case.
     *
     * @param  iterable<TableColumn>  $columns
     */
    private static function column(iterable $columns, string $named): ?TableColumn
    {
        $named = mb_strtolower(trim($named));

        foreach ($columns as $column) {
            if (mb_strtolower($column->label) === $named || mb_strtolower($column->name) === $named) {
                return $column;
            }
        }

        return null;
    }

    /** Numbers as numbers, words as words; an empty cell last either way. */
    private static function compare(mixed $a, mixed $b, bool $down): int
    {
        $a = is_array($a) ? self::shown($a) : $a;
        $b = is_array($b) ? self::shown($b) : $b;

        if ($a === null || $a === '') {
            return ($b === null || $b === '') ? 0 : 1;
        }

        if ($b === null || $b === '') {
            return -1;
        }

        $order = is_numeric($a) && is_numeric($b) ? (float) $a <=> (float) $b : strnatcasecmp((string) $a, (string) $b);

        return $down ? -$order : $order;
    }
}
