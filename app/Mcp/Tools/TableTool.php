<?php

namespace App\Mcp\Tools;

use App\Mcp\Tools\Tables\TableProblem;
use App\Models\Owner;
use App\Models\Table\Table;
use App\Models\Table\TableColumn;
use App\Models\Table\TableFolder;
use App\Support\Formula\FormulaError;
use App\Support\Formula\Parser;
use App\Support\Table\RowValues;
use App\Support\Table\TableFormulas;
use App\Support\Table\TableLimits;
use App\Support\Table\TableStorage;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\JsonSchema\Types\Type;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use RuntimeException;

/**
 * Base for the table tools shared by both MCP servers. Finding, listing and
 * folders are FiledTool's; tables add their columns and rows, which are
 * written through TableStorage exactly as the grid writes them.
 *
 * A row is given as an object of values keyed by column -- by the column's
 * name, as get-table shows it, or simply by its label.
 *
 * @extends FiledTool<TableFolder, Table>
 */
abstract class TableTool extends FiledTool
{
    /** Most rows get-table returns in one go. */
    protected const MAX_ROWS = 500;

    /** The colours a new choice is given in turn, as the grid names them. */
    protected function noun(): string
    {
        return 'table';
    }

    /**
     * @return HasMany<TableFolder, covariant Model&Owner>
     */
    protected function folders(Owner $owner): HasMany
    {
        return $owner->tableFolders();
    }

    /**
     * @return HasMany<Table, covariant Model&Owner>
     */
    protected function things(Owner $owner): HasMany
    {
        return $owner->tables();
    }

    protected function searchIn(): array
    {
        return ['title' => 'title'];
    }

    /**
     * @param  Table  $thing
     */
    protected function details(Model $thing): array
    {
        return [
            // The id column is always there; the ones added are what count
            'column_count' => max(0, $thing->columns()->count() - 1),
            'row_count' => TableStorage::count($thing),
        ];
    }

    /**
     * The table's columns as a client reads them, or just those named.
     *
     * @param  list<string>|null  $only  column names
     * @return list<array<string, mixed>>
     */
    protected function describeColumns(Table $table, ?array $only = null): array
    {
        return array_values($table->columns
            ->filter(fn (TableColumn $column) => $only === null || $column->is_primary || in_array($column->name, $only, true))
            ->map(fn (TableColumn $column) => array_filter([
                'name' => $column->name,
                'label' => $column->label,
                'type' => $column->type,
                'choices' => $this->choices($column) ?: null,
                'expression' => $column->type === 'formula' ? TableFormulas::expressionOf($column) : null,
                'summary' => TableFormulas::summaryOf($column),
                ...$this->describeSettings($column),
            ], fn ($value) => $value !== null))
            ->all());
    }

    /**
     * Columns given by name or label (any case), as their names.
     *
     * @param  list<string>  $given
     * @return list<string>
     *
     * @throws TableProblem when one is not a column of the table
     */
    protected function columnNames(Table $table, array $given): array
    {
        $columns = $table->columns->reject(fn (TableColumn $column) => $column->is_primary);

        return array_map(function (string $key) use ($columns) {
            $column = $columns->first(fn (TableColumn $column) => $column->name === $key)
                ?? $columns->first(fn (TableColumn $column) => Str::lower($column->label) === Str::lower($key));

            return $column->name ?? throw new TableProblem("This table has no column \"{$key}\". Its columns are: ".$columns->pluck('label')->join(', ').'.');
        }, $given);
    }

    /**
     * Schema for columns to add.
     */
    protected function columnsArgument(JsonSchema $schema, string $description): Type
    {
        return $schema->array()->max(50)->items($schema->object([
            'label' => $schema->string()->max(120)->description('What the column is called; its name is made from this.')->required(),
            'type' => $schema->string()->enum(TableStorage::TYPES)->description('What it holds: varchar (a line of text, the default), text (long text), integer, numeric, boolean, select (one choice), multi_select (several choices), date (YYYY-MM-DD), email, url, phone, currency, percent, rating (1-5), user (a person\'s name) or location (a place: {lat, lng, label}, or a GeoJSON Point), or formula (worked out from the rest of the row: give its "expression").'),
            'choices' => $schema->array()->max(100)->items($schema->string()->max(120))->description('For select and multi_select: the choices to offer. Values written later that are not among them are added.'),
            'expression' => $schema->string()->max(Parser::MAX_LENGTH)->description(self::EXPRESSION_HELP),
            'summary' => $schema->string()->enum(TableFormulas::SUMMARIES)->description('What the footer shows under this column, over every row: sum, avg, min, max or count.'),
            ...$this->settingsArguments($schema),
        ]))->description($description);
    }

    /** A column kind that shows its numbers to so many places. */
    protected const PLACED = ['numeric', 'currency', 'percent', 'formula'];

    /**
     * Schema for a column's settings beyond its kind, as adding and changing take them.
     *
     * @return array<string, Type>
     */
    protected function settingsArguments(JsonSchema $schema): array
    {
        return [
            'currency' => $schema->string()->max(8)->nullable()->description('For currency columns, and formula columns shown as money: its symbol, like "฿" or "€". "$" when left out; for a formula, "" or null shows it as a plain number.'),
            'decimals' => $schema->integer()->min(0)->max(6)->nullable()->description('For numeric, currency, percent and formula columns: the decimal places its numbers are shown to (only shown -- what is kept stays exact). Null: as usual.'),
            'lowest' => $schema->number()->nullable()->description('For integer, numeric, currency and percent columns: the lowest value it takes; anything lower is refused, however it comes. Null: none.'),
            'highest' => $schema->number()->nullable()->description('As lowest, the highest value it takes.'),
            'longest' => $schema->integer()->min(1)->max(TableLimits::LONGEST)->nullable()->description('For varchar, text, email, url and phone columns: the most characters it takes; anything longer is refused. Null: any length.'),
            'unique' => $schema->boolean()->description('For varchar, text, email, url, phone, select, user, integer, numeric, currency, percent and date columns: true takes each value in one row only (words compared without regard to case, empty cells not counting); a value another row has is refused. Rows that already share a value are kept, and said back in "repeated" for the user to choose which to keep. False: any.'),
        ];
    }

    /**
     * Rules for those settings, under each of `$key`'s items.
     *
     * @return array<string, mixed>
     */
    protected function settingsRules(string $key): array
    {
        return [
            "{$key}.*.currency" => ['sometimes', 'nullable', 'string', 'max:8'],
            "{$key}.*.decimals" => ['sometimes', 'nullable', 'integer', 'min:0', 'max:6'],
            "{$key}.*.lowest" => ['sometimes', 'nullable', 'numeric'],
            "{$key}.*.highest" => ['sometimes', 'nullable', 'numeric'],
            "{$key}.*.longest" => ['sometimes', 'nullable', 'integer', 'min:1', 'max:'.TableLimits::LONGEST],
            "{$key}.*.unique" => ['sometimes', 'boolean'],
        ];
    }

    /**
     * A column's settings as given, put into what it keeps: each only on a
     * kind it means something for, null taking it away.
     *
     * @param  array<string, mixed>  $meta
     * @param  array<string, mixed>  $given
     * @return array<string, mixed>
     *
     * @throws TableProblem when a setting doesn't suit the column's kind
     */
    protected function settingsInto(array $meta, string $type, string $label, array $given): array
    {
        $refuse = fn (string $setting, string $kinds) => throw new TableProblem("\"{$label}\" holds {$type}; only {$kinds} columns take \"{$setting}\".");

        if (array_key_exists('currency', $given)) {
            in_array($type, ['currency', 'formula'], true) || $refuse('currency', 'currency and formula');
            $meta['currencySymbol'] = $given['currency'] === null ? ($type === 'formula' ? '' : null) : (string) $given['currency'];
        }

        if (array_key_exists('decimals', $given)) {
            in_array($type, self::PLACED, true) || $refuse('decimals', 'numeric, currency, percent and formula');
            $meta['decimals'] = $given['decimals'] === null ? null : (int) $given['decimals'];
        }

        $limits = is_array($meta['limits'] ?? null) ? $meta['limits'] : [];

        foreach (['lowest' => 'min', 'highest' => 'max'] as $from => $to) {
            if (array_key_exists($from, $given)) {
                in_array($type, TableLimits::KINDS, true) || $refuse($from, 'integer, numeric, currency and percent');
                $limits[$to] = $given[$from] === null ? null : $given[$from] + 0;
            }
        }

        if (array_key_exists('longest', $given)) {
            in_array($type, TableLimits::WORDS, true) || $refuse('longest', 'varchar, text, email, url and phone');
            $limits['longest'] = $given['longest'] === null ? null : (int) $given['longest'];
        }

        if (array_key_exists('unique', $given)) {
            in_array($type, TableLimits::UNIQUE, true) || $refuse('unique', 'varchar, text, email, url, phone, select, user, integer, numeric, currency, percent and date');
            $limits['unique'] = $given['unique'] ? true : null;
        }

        if (isset($limits['min'], $limits['max']) && $limits['max'] < $limits['min']) {
            throw new TableProblem("\"{$label}\"'s highest ({$limits['max']}) can't be below its lowest ({$limits['min']}).");
        }

        $limits = array_filter($limits, fn ($value) => $value !== null);

        if (array_key_exists('limits', $meta) || $limits !== []) {
            $meta['limits'] = $limits === [] ? null : $limits;
        }

        return $meta;
    }

    /**
     * What a column keeps beyond its kind, as the settings it is given by.
     *
     * @return array<string, mixed>
     */
    private function describeSettings(TableColumn $column): array
    {
        $meta = $column->options_meta ?? [];
        $meta = array_is_list($meta) ? [] : $meta;
        $limits = is_array($meta['limits'] ?? null) ? $meta['limits'] : [];

        return [
            'currency' => in_array($column->type, ['currency', 'formula'], true) && ($meta['currencySymbol'] ?? '') !== '' ? $meta['currencySymbol'] : null,
            'decimals' => in_array($column->type, self::PLACED, true) && is_int($meta['decimals'] ?? null) ? $meta['decimals'] : null,
            'lowest' => in_array($column->type, TableLimits::KINDS, true) && is_numeric($limits['min'] ?? null) ? $limits['min'] + 0 : null,
            'highest' => in_array($column->type, TableLimits::KINDS, true) && is_numeric($limits['max'] ?? null) ? $limits['max'] + 0 : null,
            'longest' => TableLimits::longestOf($column),
            'unique' => TableLimits::uniqueOf($column) ?: null,
        ];
    }

    /** How a formula is written, for the schemas that take one */
    protected const EXPRESSION_HELP = 'For a formula column: how its value is worked out from the rest of the row, '
        .'like a spreadsheet\'s. Name a column by its name or, in brackets, its label, and a parameter by its name: '
        .'cny * rate, round([Cost (THB)] / people), if(kind = "estimate", 0, cost), date(start) + day - 1, '
        .'text(date, "D j M"). Functions: if, sum, avg, min, max, count, round, floor, ceil, abs, coalesce, '
        .'text, upper, lower, len, date, today, year, month, day, weekday, days. Beyond the table, among the same '
        .'owner\'s things, by title or ref_id: trip("Shanghai").total_cost (also stops_cost, rides_cost, stays_cost, '
        .'nights, day_count, start_date, end_date, currency), trip("Shanghai").day(5).date (and .cost, .stops), '
        .'trip("Shanghai").stay(1).cost (and .nights, .name); table("Budget").thb is that column as a list: '
        .'sum(table("Budget").thb), sum(if(table("Budget").day = 5, table("Budget").thb, 0)).';

    /**
     * Schema for parameters to set.
     */
    protected function parametersArgument(JsonSchema $schema): Type
    {
        return $schema->object()->description('Parameters to set: named values the formulas share, e.g. {"rate": 5, "people": 2, "start": "2026-12-03"}. A number, text, true/false, or a date as YYYY-MM-DD; null takes one away. The others are kept.');
    }

    /**
     * Sets parameters by name, keeping the rest; null takes one away.
     *
     * @param  array<string, mixed>  $given
     *
     * @throws TableProblem when one can't be a parameter
     */
    protected function setParameters(Table $table, array $given): void
    {
        // Name => value, in the order they are shown; a name matches whatever its case
        $values = array_column($table->parameters ?? [], 'value', 'name');

        foreach ($given as $name => $value) {
            $name = (string) $name;
            $same = array_values(array_filter(array_keys($values), fn ($kept) => mb_strtolower((string) $kept) === mb_strtolower($name)));
            $key = $same[0] ?? $name;

            if ($value === null) {
                unset($values[$key]);
            } else {
                $values[$key] = $value;
            }
        }

        $parameters = array_map(fn ($name, $value) => ['name' => (string) $name, 'value' => $value], array_keys($values), array_values($values));

        try {
            $table->parameters = TableFormulas::cleanParameters($table, $parameters);
        } catch (FormulaError $problem) {
            throw new TableProblem($problem->getMessage());
        }
    }

    /**
     * Schema for rows to write.
     */
    protected function rowsArgument(JsonSchema $schema, string $description): Type
    {
        return $schema->array()->max(1000)->items(
            $schema->object()->description('Values keyed by column label or name, e.g. {"Owner": "Ada", "Budget": 300}. A multi_select takes a list.'),
        )->description($description);
    }

    /**
     * Validation rules for columns to add, under the given key.
     *
     * @return array<string, array<int, mixed>>
     */
    protected function columnRules(string $key): array
    {
        return [
            $key => ['nullable', 'array', 'max:50'],
            "{$key}.*.label" => ['required', 'string', 'max:120'],
            "{$key}.*.type" => ['nullable', 'string', Rule::in(TableStorage::TYPES)],
            "{$key}.*.choices" => ['nullable', 'array', 'max:100'],
            "{$key}.*.choices.*" => ['string', 'max:120'],
            "{$key}.*.expression" => ['nullable', 'string', 'max:'.Parser::MAX_LENGTH],
            "{$key}.*.summary" => ['nullable', Rule::in(TableFormulas::SUMMARIES)],
            ...$this->settingsRules($key),
        ];
    }

    /**
     * Adds columns to the table, last in line.
     *
     * @param  list<array<string, mixed>>  $columns  each with its label, and its type, choices, expression, summary and settings (settingsInto) when given
     *
     * @throws TableProblem when a formula can't be worked out
     */
    protected function addColumns(Table $table, array $columns): void
    {
        foreach ($columns as $column) {
            $type = $column['type'] ?? 'varchar';

            // A formula may name a column added just before it
            $table->unsetRelation('columns');
            $this->checkExpression($table, $column['label'], $type, $column['expression'] ?? null);

            TableStorage::newColumn($table, [
                'label' => $column['label'],
                'type' => $type,
                'options_meta' => $this->settingsInto(array_filter([
                    'options' => $this->options($column['choices'] ?? []),
                    'expression' => $type === 'formula' ? $column['expression'] : null,
                    'summary' => $column['summary'] ?? null,
                ], fn ($value) => $value !== null), $type, $column['label'], array_filter($column, fn ($value) => $value !== null)),
            ]);
        }

        $table->unsetRelation('columns');
    }

    /**
     * A formula column needs a formula this table can work out.
     *
     * @throws TableProblem
     */
    protected function checkExpression(Table $table, string $label, string $type, ?string $expression, ?string $for = null): void
    {
        if ($type !== 'formula') {
            return;
        }

        $problem = blank($expression)
            ? 'A formula column needs an "expression", e.g. cny * rate.'
            : TableFormulas::problem($table, (string) $expression, $for);

        if ($problem !== null) {
            throw new TableProblem("The formula for \"{$label}\": {$problem}");
        }
    }

    /**
     * A row's values keyed by column name, from values keyed by name or label.
     * Choices a select doesn't offer yet are added to it, as the grid does.
     *
     * @param  array<array-key, mixed>  $given
     * @return array<string, mixed>
     *
     * @throws TableProblem when a key matches no column
     */
    protected function rowValues(Table $table, array $given): array
    {
        try {
            return RowValues::of($table, $given);
        } catch (RuntimeException $e) {
            throw new TableProblem($e->getMessage());
        }
    }

    /**
     * The choices a select column offers.
     *
     * @return list<string>
     */
    private function choices(TableColumn $column): array
    {
        return RowValues::choices($column);
    }

    /**
     * Choices as the grid keeps them, each with an id and a colour of its own.
     *
     * @param  array<array-key, string>  $values
     * @return list<array{id: string, value: string, color: string}>
     */
    private function options(array $values, int $after = 0): array
    {
        return RowValues::options($values, $after);
    }
}
