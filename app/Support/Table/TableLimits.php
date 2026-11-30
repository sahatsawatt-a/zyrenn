<?php

namespace App\Support\Table;

use App\Models\Table\Table;
use App\Models\Table\TableColumn;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * The values a number column takes: from a lowest to a highest, either or
 * both, kept in its options_meta as "limits". A value outside them is
 * refused in words, however it came: typed in the grid, sent by an agent,
 * written by a workflow or imported. Nothing is checked that isn't being
 * written, and an empty cell is always allowed.
 *
 * A column can also take each value only once ("unique" in its limits): a
 * value another row already has is refused the same way, words compared
 * without regard to case. Empty cells never count as the same. Rows that
 * shared a value before, or were imported sharing one, are kept and marked
 * (`repeated`), for someone to choose which to keep.
 *
 * Kept in both: features/tables/lib/limits.ts says the same before the grid
 * sends anything.
 */
class TableLimits
{
    /** The column kinds that hold numbers, and so can have limits. */
    public const KINDS = ['integer', 'numeric', 'currency', 'percent'];

    /** The column kinds that hold words, and so can have a longest length. */
    public const WORDS = ['varchar', 'text', 'email', 'url', 'phone'];

    /** The column kinds whose values can be kept one to a row. */
    public const UNIQUE = ['varchar', 'text', 'email', 'url', 'phone', 'select', 'user', 'integer', 'numeric', 'currency', 'percent', 'date'];

    /** The most characters a column's longest can be set to. */
    public const LONGEST = 100000;

    /** The longest a words column takes, in characters; null when it has none. */
    public static function longestOf(TableColumn $column): ?int
    {
        $meta = $column->options_meta ?? [];
        $longest = ! array_is_list($meta) ? ($meta['limits']['longest'] ?? null) : null;

        return in_array($column->type, self::WORDS, true) && is_numeric($longest) && (int) $longest > 0 ? (int) $longest : null;
    }

    /** Whether a column takes each value in one row only. */
    public static function uniqueOf(TableColumn $column): bool
    {
        $meta = $column->options_meta ?? [];

        return in_array($column->type, self::UNIQUE, true) && ! array_is_list($meta) && ($meta['limits']['unique'] ?? false) === true;
    }

    /**
     * The row, other than `$except`, that already has `$value` in a unique
     * column; null when none has, or the value is empty.
     */
    public static function takenBy(Table $table, TableColumn $column, mixed $value, ?int $except = null): ?int
    {
        $stored = TableStorage::toStored($column, $value);

        if ($stored === null || $stored === '') {
            return null;
        }

        $query = DB::table(TableStorage::physicalName($table))
            ->when($except !== null, fn ($query) => $query->where('id', '!=', $except))
            ->orderBy('id');

        if (! self::worded($column)) {
            $id = $query->where($column->name, $stored)->value('id');

            return $id === null ? null : (int) $id;
        }

        // Narrowed by the database without regard to case (a % or _ in it only widens), then compared exactly
        $wanted = self::sameKey($column, $stored);
        $found = $query->whereLike($column->name, (string) $stored)->get(['id', $column->name])
            ->first(fn (object $row) => self::sameKey($column, $row->{$column->name}) === $wanted);

        return $found === null ? null : (int) $found->id;
    }

    /**
     * A value more than one row has in a unique column, said: rows from
     * before it was made unique, or imported. Null when each value is in one
     * row only, or it isn't unique.
     */
    public static function repeated(Table $table, TableColumn $column): ?string
    {
        if (! self::uniqueOf($column)) {
            return null;
        }

        $counts = [];
        $shown = [];

        foreach (DB::table(TableStorage::physicalName($table))->whereNotNull($column->name)->orderBy('id')->pluck($column->name) as $value) {
            $key = self::sameKey($column, $value);

            if ($key !== null) {
                $counts[$key] = ($counts[$key] ?? 0) + 1;
                $shown[$key] ??= $value;
            }
        }

        $key = array_key_first(array_filter($counts, fn (int $count) => $count > 1));

        if ($key === null) {
            return null;
        }

        return __('“:column” has “:value” in :rows rows, but takes each value once: choose which to keep.', [
            'column' => $column->label,
            'value' => self::shown($column, $shown[$key]),
            'rows' => $counts[$key],
        ]);
    }

    /**
     * @return array{min: float|null, max: float|null}|null
     */
    public static function of(TableColumn $column): ?array
    {
        $meta = $column->options_meta ?? [];
        $limits = ! array_is_list($meta) ? ($meta['limits'] ?? null) : null;

        if (! in_array($column->type, self::KINDS, true) || ! is_array($limits)) {
            return null;
        }

        $min = is_numeric($limits['min'] ?? null) ? (float) $limits['min'] : null;
        $max = is_numeric($limits['max'] ?? null) ? (float) $limits['max'] : null;

        return $min === null && $max === null ? null : ['min' => $min, 'max' => $max];
    }

    /**
     * Why `$value` can't go in `$column`, or null when it can.
     */
    public static function refusal(TableColumn $column, mixed $value): ?string
    {
        $longest = self::longestOf($column);

        // Words longer than the column takes: the grid's box stops at it, so this is from elsewhere
        if ($longest !== null && is_string($value) && mb_strlen($value) > $longest) {
            return __('“:column” takes at most :longest characters; this has :has.', [
                'column' => $column->label,
                'longest' => $longest,
                'has' => mb_strlen($value),
            ]);
        }

        $limits = self::of($column);

        if ($limits === null || $value === null || $value === '' || ! is_numeric($value)) {
            return null;
        }

        $number = (float) $value;
        $low = $limits['min'] !== null && $number < $limits['min'];
        $high = $limits['max'] !== null && $number > $limits['max'];

        if (! $low && ! $high) {
            return null;
        }

        return __('“:column” takes :range; :value is outside it.', [
            'column' => $column->label,
            'range' => self::said($limits),
            'value' => self::number($number),
        ]);
    }

    /**
     * Refuses the first value given that is outside its column's limits, or
     * -- unless `$repeats` lets it in, as an import does -- that another row
     * than `$row` already has in a unique column.
     *
     * @param  array<string, mixed>  $values  keyed by column name
     *
     * @throws ValidationException
     */
    public static function check(Table $table, array $values, ?int $row = null, bool $repeats = false): void
    {
        foreach ($table->columns as $column) {
            if (! array_key_exists($column->name, $values)) {
                continue;
            }

            $value = $values[$column->name];
            $why = self::refusal($column, $value);

            if ($why === null && ! $repeats && self::uniqueOf($column) && ($other = self::takenBy($table, $column, $value, $row)) !== null) {
                $why = __('“:column” already has “:value” (ID :row); each value can be in one row only.', [
                    'column' => $column->label,
                    'value' => self::shown($column, TableStorage::toStored($column, $value)),
                    'row' => $other,
                ]);
            }

            if ($why !== null) {
                throw ValidationException::withMessages([$column->name => $why]);
            }
        }
    }

    /** What a unique column's values are compared by: words in lower case, numbers as numbers; null when empty. */
    private static function sameKey(TableColumn $column, mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        return match (true) {
            self::worded($column) => mb_strtolower((string) $value),
            in_array($column->type, self::KINDS, true) => is_numeric($value) ? self::number((float) $value) : null,
            default => (string) $value,
        };
    }

    /** Whether a column's values are words, compared without regard to case. */
    private static function worded(TableColumn $column): bool
    {
        return ! in_array($column->type, [...self::KINDS, 'date'], true);
    }

    /** A kept value as it is said in a refusal. */
    private static function shown(TableColumn $column, mixed $value): string
    {
        return in_array($column->type, self::KINDS, true) && is_numeric($value) ? self::number((float) $value) : (string) $value;
    }

    /**
     * @param  array{min: float|null, max: float|null}  $limits
     */
    private static function said(array $limits): string
    {
        return match (true) {
            $limits['min'] !== null && $limits['max'] !== null => __('values from :min to :max', ['min' => self::number($limits['min']), 'max' => self::number($limits['max'])]),
            $limits['min'] !== null => __('values of :min or more', ['min' => self::number($limits['min'])]),
            default => __('values of :max or less', ['max' => self::number($limits['max'])]),
        };
    }

    private static function number(float $value): string
    {
        return rtrim(rtrim(number_format($value, 4, '.', ''), '0'), '.');
    }
}
