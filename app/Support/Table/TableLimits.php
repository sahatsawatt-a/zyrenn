<?php

namespace App\Support\Table;

use App\Models\Table\TableColumn;
use Illuminate\Validation\ValidationException;

/**
 * The values a number column takes: from a lowest to a highest, either or
 * both, kept in its options_meta as "limits". A value outside them is
 * refused in words, however it came: typed in the grid, sent by an agent,
 * written by a workflow or imported. Nothing is checked that isn't being
 * written, and an empty cell is always allowed.
 *
 * Kept in both: features/tables/lib/limits.ts says the same before the grid
 * sends anything.
 */
class TableLimits
{
    /** The column kinds that hold numbers, and so can have limits. */
    public const KINDS = ['integer', 'numeric', 'currency', 'percent'];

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
     * Refuses the first value given that is outside its column's limits.
     *
     * @param  iterable<TableColumn>  $columns
     * @param  array<string, mixed>  $values  keyed by column name
     *
     * @throws ValidationException
     */
    public static function check(iterable $columns, array $values): void
    {
        foreach ($columns as $column) {
            if (array_key_exists($column->name, $values) && ($why = self::refusal($column, $values[$column->name])) !== null) {
                throw ValidationException::withMessages([$column->name => $why]);
            }
        }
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
