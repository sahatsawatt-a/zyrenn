<?php

namespace App\Support\Table;

use App\Models\Table\Table;
use App\Models\Table\TableColumn;

/**
 * A table's colour rules: a column, a test, a colour, for its cell or its whole
 * row, tried in order. Kept with the table, for everyone who may see it. The
 * tests themselves are worked out where the rows are drawn, by the same code as
 * the filters (features/tables/composables/filterCompare.ts). A rule goes when
 * its column does.
 *
 * @phpstan-type Rule array{id: string, column: string, condition: string, value: string, upTo: string, tone: string, scope: string}
 */
final class TableFormats
{
    public const CONDITIONS = ['equals', 'contains', 'gt', 'lt', 'between', 'is_empty', 'is_not_empty'];

    public const SCOPES = ['cell', 'row'];

    /** As features/tables/composables/tones.ts names them. */
    public const TONES = ['amber', 'sky', 'purple', 'emerald', 'fuchsia', 'indigo', 'rose', 'cyan'];

    public const MOST_RULES = 30;

    /**
     * The rules as they stand, leaving out any whose column has been taken away.
     *
     * @return list<Rule>
     */
    public static function of(Table $table): array
    {
        return self::clean($table, $table->format_rules ?? []);
    }

    /**
     * What is kept of rules sent or stored: only what a rule has, and only the
     * rules on a column the table has.
     *
     * @param  array<array-key, mixed>  $rules
     * @return list<Rule>
     */
    public static function clean(Table $table, array $rules): array
    {
        $names = $table->columns
            ->reject(fn (TableColumn $column) => $column->is_primary)
            ->map(fn (TableColumn $column) => $column->name)
            ->all();
        $kept = [];

        foreach ($rules as $rule) {
            if (is_array($rule) && in_array($rule['column'] ?? null, $names, true)) {
                $kept[] = [
                    'id' => (string) ($rule['id'] ?? ''),
                    'column' => (string) $rule['column'],
                    'condition' => (string) ($rule['condition'] ?? 'equals'),
                    'value' => (string) ($rule['value'] ?? ''),
                    'upTo' => (string) ($rule['upTo'] ?? ''),
                    'tone' => (string) ($rule['tone'] ?? 'amber'),
                    'scope' => (string) ($rule['scope'] ?? 'cell'),
                ];
            }
        }

        return $kept;
    }

    /**
     * The column names rules read, for a reader that takes only some columns.
     *
     * @param  list<Rule>  $rules
     * @return list<string>
     */
    public static function columnsOf(array $rules): array
    {
        return array_values(array_unique(array_map(fn (array $rule) => $rule['column'], $rules)));
    }
}
