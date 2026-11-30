<?php

namespace App\Support\Table;

use App\Models\Table\Table;
use App\Models\Table\TableColumn;
use App\Support\Maps\PlaceRefs;
use App\Support\Workflow\Inbound\TableWatch;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use InvalidArgumentException;

/**
 * Where a table's rows actually live: a real database table of their own,
 * `user_table_<ref_id>`, with one column for each of the table's columns.
 *
 * This is the only place that changes a schema, and no identifier it writes
 * ever comes from a request. A table's name is its ref_id; a column's name is
 * made here from its label and checked against a strict pattern before any
 * statement is built from it.
 */
class TableStorage
{
    /** The kinds of column a table can have, as the grid names them. */
    public const TYPES = [
        'varchar', 'text', 'integer', 'numeric', 'boolean', 'select',
        'multi_select', 'date', 'email', 'url', 'phone', 'currency',
        'percent', 'rating', 'user', 'location', 'formula',
    ];

    /**
     * How each kind is stored. Kinds that share a storage can be switched
     * between freely; any other change would mean converting every value.
     */
    private const STORAGE = [
        'varchar' => 'string', 'email' => 'string', 'url' => 'string',
        'phone' => 'string', 'select' => 'string', 'user' => 'string',
        'text' => 'text',
        'integer' => 'integer', 'percent' => 'integer', 'rating' => 'integer',
        'numeric' => 'decimal', 'currency' => 'decimal',
        'boolean' => 'boolean',
        'date' => 'date',
        'multi_select' => 'json',
        // A place: {lat, lng, label} -- see toLocation()
        'location' => 'location',
        // Worked out from the rest of the row as it is read (TableFormulas), never kept
        'formula' => 'computed',
    ];

    /** Names the database already gives every row. */
    private const RESERVED = ['id', 'created_at', 'updated_at'];

    /** A name safe to build a statement from, in every database this runs on. */
    private const SAFE_NAME = '/^[a-z][a-z0-9_]{0,47}$/';

    /** The database table a table's rows are kept in. */
    public static function physicalName(Table $table): string
    {
        return 'user_table_'.$table->ref_id;
    }

    /**
     * Makes the table its rows will be kept in, and the one column every table
     * has: the row's own number, which cannot be edited, hidden or removed.
     */
    public static function create(Table $table): void
    {
        Schema::create(self::physicalName($table), function (Blueprint $blueprint) {
            $blueprint->id();
            $blueprint->timestamps();
        });

        $column = $table->columns()->make([
            'label' => 'ID',
            'type' => 'integer',
            'width' => 70,
            'sort_order' => 0,
        ]);
        $column->name = 'id';
        $column->is_primary = true;
        $column->save();
    }

    /** Throws the rows away with the table. */
    public static function drop(Table $table): void
    {
        Schema::dropIfExists(self::physicalName($table));
    }

    /**
     * A column name for a new label: snake_case, starting with a letter, not
     * one the database keeps for itself, and not already taken on this table.
     */
    public static function nameFor(Table $table, string $label): string
    {
        // Anything that is not a letter or digit becomes a single underscore
        $base = Str::of($label)->ascii()->lower()
            ->replaceMatches('/[^a-z0-9]+/', '_')->trim('_')
            ->limit(40, '')->rtrim('_')->toString();

        if ($base === '' || ! ctype_alpha($base[0])) {
            $base = 'column_'.$base;
        }

        $taken = $table->columns()->pluck('name')->all();
        $name = $base;

        for ($copy = 2; in_array($name, [...$taken, ...self::RESERVED], true); $copy++) {
            $name = $base.'_'.$copy;
        }

        return self::assertSafe($name);
    }

    /**
     * Gives the table a new column, last in line: named here from its label,
     * described in table_columns, and added to every row.
     *
     * @param  array<string, mixed>  $attributes  label and type, and any of width and options_meta
     */
    public static function newColumn(Table $table, array $attributes): TableColumn
    {
        return DB::transaction(function () use ($table, $attributes) {
            $column = $table->columns()->make([
                'width' => 180,
                ...$attributes,
                'sort_order' => (int) $table->columns()->max('sort_order') + 1,
            ]);
            $column->name = self::nameFor($table, $column->label);
            $column->save();

            if (! self::isComputed($column->type)) {
                self::addColumn($table, $column->name, $column->type);
            }

            return $column;
        });
    }

    /** Adds the column to the rows, stored the way its kind is stored. */
    public static function addColumn(Table $table, string $name, string $type): void
    {
        self::assertSafe($name);
        $storage = self::storageOf($type);

        Schema::table(self::physicalName($table), function (Blueprint $blueprint) use ($name, $storage) {
            match ($storage) {
                'string' => $blueprint->string($name)->nullable(),
                'text' => $blueprint->text($name)->nullable(),
                'integer' => $blueprint->bigInteger($name)->nullable(),
                'decimal' => $blueprint->decimal($name, 20, 4)->nullable(),
                'boolean' => $blueprint->boolean($name)->nullable(),
                'date' => $blueprint->date($name)->nullable(),
                'json', 'location' => $blueprint->jsonb($name)->nullable(),
                default => throw new InvalidArgumentException("No storage called \"{$storage}\"."),
            };
        });
    }

    /** Takes the column off every row. */
    public static function dropColumn(Table $table, string $name): void
    {
        self::assertSafe($name);

        Schema::table(self::physicalName($table), function (Blueprint $blueprint) use ($name) {
            $blueprint->dropColumn($name);
        });
    }

    /** Whether a column of this kind is worked out rather than kept: it has no place in the rows. */
    public static function isComputed(string $type): bool
    {
        return self::storageOf($type) === 'computed';
    }

    /** Whether a column could change from one kind to another without converting its values. */
    public static function canChange(string $from, string $to): bool
    {
        return self::storageOf($from) === self::storageOf($to);
    }

    /**
     * A value as the grid sent it, made ready to store in a column of this kind.
     */
    public static function toStored(TableColumn $column, mixed $value): mixed
    {
        if ($value === null || $value === '') {
            return self::storageOf($column->type) === 'string' || $column->type === 'text' ? $value : null;
        }

        return match (self::storageOf($column->type)) {
            'integer' => is_numeric($value) ? (int) round((float) $value) : null,
            'decimal' => is_numeric($value) ? (string) $value : null,
            'boolean' => filter_var($value, FILTER_VALIDATE_BOOLEAN),
            'date' => rescue(fn () => Carbon::parse((string) $value)->toDateString(), null, false),
            'json' => json_encode(array_values(is_array($value) ? $value : (json_decode((string) $value, true) ?? []))),
            'location' => ($place = self::toLocation(PlaceRefs::filledIn($column, $value))) === null ? null : json_encode($place),
            default => is_scalar($value) ? (string) $value : json_encode($value),
        };
    }

    /**
     * A stored value as the grid reads it: numbers as numbers, flags as flags,
     * and a multi-select as the list it is rather than the text it was kept as.
     */
    public static function toGrid(TableColumn $column, mixed $value): mixed
    {
        if ($value === null) {
            return self::storageOf($column->type) === 'json' ? [] : null;
        }

        return match (self::storageOf($column->type)) {
            'integer' => (int) $value,
            'decimal' => (float) $value,
            'boolean' => (bool) $value,
            'json' => is_array($value) ? $value : (json_decode((string) $value, true) ?? []),
            'location' => self::toLocation(is_array($value) ? $value : json_decode((string) $value, true)),
            default => $value,
        };
    }

    /**
     * A place as a location cell keeps it: {lat, lng, label}, WGS84, the label
     * being its address or name, and "place" when it is a saved place. Taken from that shape, from a GeoJSON point
     * ({type: Point, coordinates: [lng, lat]}, a label in its properties), or
     * from "lat, lng" text. Anything else is no place at all.
     *
     * @return array{lat: float, lng: float, label: string, place?: string}|null
     */
    public static function toLocation(mixed $value): ?array
    {
        if (is_string($value) && preg_match('/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/', $value, $match)) {
            $value = ['lat' => $match[1], 'lng' => $match[2]];
        }

        if (! is_array($value)) {
            return null;
        }

        if (($value['type'] ?? null) === 'Feature') {
            $value = [...($value['geometry'] ?? []), 'label' => $value['properties']['label'] ?? $value['properties']['name'] ?? null];
        }

        if (($value['type'] ?? null) === 'Point' && is_array($value['coordinates'] ?? null)) {
            $value = ['lng' => $value['coordinates'][0] ?? null, 'lat' => $value['coordinates'][1] ?? null, 'label' => $value['label'] ?? null];
        }

        $lat = $value['lat'] ?? null;
        $lng = $value['lng'] ?? $value['lon'] ?? null;

        if (! is_numeric($lat) || ! is_numeric($lng) || abs((float) $lat) > 90 || abs((float) $lng) > 180) {
            return null;
        }

        $label = $value['label'] ?? $value['address'] ?? $value['name'] ?? '';
        $place = $value['place'] ?? null;

        return [
            'lat' => round((float) $lat, 7),
            'lng' => round((float) $lng, 7),
            'label' => is_scalar($label) ? mb_substr(trim((string) $label), 0, 300) : '',
            // One of the owner's saved places, when it is one: see PlaceRefs
            ...(is_string($place) && preg_match('/^[a-z0-9]{1,16}$/', $place) ? ['place' => $place] : []),
        ];
    }

    /** How many rows the table holds. */
    public static function count(Table $table): int
    {
        return DB::table(self::physicalName($table))->count();
    }

    /**
     * How many rows each table holds, by the table's id: asked in one
     * statement per 200 tables (one each before), well under SQLite's 500
     * parts a statement.
     *
     * @param  iterable<Table>  $tables
     * @return array<int, int>
     */
    public static function counts(iterable $tables): array
    {
        $counts = [];

        foreach (collect($tables)->chunk(200) as $chunk) {
            $union = $chunk->map(fn (Table $table) => DB::table(self::physicalName($table))->selectRaw('cast(? as integer) as id, count(*) as n', [$table->id]))
                ->reduce(fn (?Builder $all, Builder $one) => $all === null ? $one : $all->unionAll($one));

            foreach ($union?->get() ?? [] as $row) {
                $counts[(int) $row->id] = (int) $row->n;
            }
        }

        return $counts;
    }

    /**
     * Every row of a table, in the order they were added, as the grid reads them.
     *
     * @return list<array<string, mixed>>
     */
    public static function rows(Table $table): array
    {
        return TableFormulas::apply($table, PlaceRefs::rows($table, array_values(DB::table(self::physicalName($table))
            ->orderBy('id')
            ->get()
            ->map(fn (object $row) => self::forGrid($table, $row))
            ->all())));
    }

    /**
     * A page of rows, in the order they were added, as the grid reads them:
     * optionally only those whose text holds $search (any case), and only the
     * columns named. Answers with the page and how many rows match in all.
     *
     * @param  list<string>|null  $only  column names; null for every column
     * @return array{rows: list<array<string, mixed>>, total: int}
     */
    public static function page(Table $table, int $limit, int $offset = 0, ?string $search = null, ?array $only = null): array
    {
        $query = DB::table(self::physicalName($table));

        if (filled($search)) {
            $searchable = $table->columns
                ->filter(fn (TableColumn $column) => in_array(self::storageOf($column->type), ['string', 'text'], true))
                ->pluck('name');

            $query->where(function ($match) use ($searchable, $search) {
                foreach ($searchable as $name) {
                    $match->orWhereLike($name, '%'.$search.'%');
                }

                // No column holds text: nothing can match
                if ($searchable->isEmpty()) {
                    $match->whereRaw('1 = 0');
                }
            });
        }

        $total = (clone $query)->count();

        $rows = TableFormulas::apply($table, PlaceRefs::rows($table, array_values($query->orderBy('id')->offset($offset)->limit($limit)->get()
            ->map(fn (object $row) => self::forGrid($table, $row))
            ->all())));

        if ($only !== null) {
            $rows = array_map(fn (array $values) => array_intersect_key($values, array_flip(['id', ...$only])), $rows);
        }

        return ['rows' => $rows, 'total' => $total];
    }

    /**
     * Adds a row, with any values given, keyed by column name, and returns its id.
     * `$repeats` lets in a value another row has in a unique column, to be
     * marked there: an import, whose rows are chosen from afterwards.
     *
     * @param  array<string, mixed>  $values
     */
    public static function insertRow(Table $table, array $values = [], bool $repeats = false): int
    {
        // A number outside its column's limits, or a value another row has in a unique column, is refused before anything is written
        TableLimits::check($table, $values, repeats: $repeats);

        $id = DB::table(self::physicalName($table))->insertGetId([
            ...self::stored($table, $values),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $table->touch();
        TableWatch::written($table, $id, TableWatch::ADDED);

        return $id;
    }

    /**
     * Puts a deleted row back under the id it had, unless a row has that id.
     * The database's own count of ids is moved past it, so it is never given
     * out again.
     *
     * @param  array<string, mixed>  $values
     */
    public static function restoreRow(Table $table, int $id, array $values): int
    {
        $name = self::physicalName($table);

        if (! DB::table($name)->where('id', $id)->exists()) {
            DB::table($name)->insert([
                ...self::stored($table, $values),
                'id' => $id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            if (DB::connection()->getDriverName() === 'pgsql') {
                DB::statement('select setval(pg_get_serial_sequence(?, \'id\'), greatest((select max(id) from "'.$name.'"), nextval(pg_get_serial_sequence(?, \'id\'))))', [$name, $name]);
            }

            $table->touch();
            TableWatch::written($table, $id, TableWatch::ADDED);
        }

        return $id;
    }

    /**
     * Writes values, keyed by column name, into a row. False when there is no such row.
     *
     * @param  array<string, mixed>  $values
     */
    public static function updateRow(Table $table, int $id, array $values): bool
    {
        // As for a new row, this row's own value not counting; a row put back after a delete is never refused (restoreRow)
        TableLimits::check($table, $values, $id);

        $changed = DB::table(self::physicalName($table))
            ->where('id', $id)
            ->update([...self::stored($table, $values), 'updated_at' => now()]);

        if ($changed === 0 && ! DB::table(self::physicalName($table))->where('id', $id)->exists()) {
            return false;
        }

        $table->touch();
        TableWatch::written($table, $id, TableWatch::CHANGED);

        return true;
    }

    /**
     * Deletes rows by id, and says how many went.
     *
     * @param  list<int>  $ids
     */
    public static function deleteRows(Table $table, array $ids): int
    {
        TableWatch::deleting($table, $ids);
        $deleted = DB::table(self::physicalName($table))->whereIn('id', $ids)->delete();
        $table->touch();

        return $deleted;
    }

    /**
     * Values keyed by column name, as the database keeps them. Only the table's
     * own columns are written, and never the id the database gives out.
     *
     * @param  array<string, mixed>  $values
     * @return array<string, mixed>
     */
    private static function stored(Table $table, array $values): array
    {
        $stored = [];

        foreach ($table->columns as $column) {
            if (! $column->is_primary && ! self::isComputed($column->type) && array_key_exists($column->name, $values)) {
                $stored[$column->name] = self::toStored($column, $values[$column->name]);
            }
        }

        return $stored;
    }

    /**
     * One row, as the grid reads it.
     *
     * @return array<string, mixed>|null
     */
    public static function row(Table $table, int $id): ?array
    {
        $found = DB::table(self::physicalName($table))->where('id', $id)->first();

        return $found ? TableFormulas::apply($table, PlaceRefs::rows($table, [self::forGrid($table, $found)]))[0] : null;
    }

    /**
     * A stored row with each value turned back into what the grid reads.
     *
     * @return array<string, mixed>
     */
    private static function forGrid(Table $table, object $row): array
    {
        $stored = (array) $row;
        $values = ['id' => (int) $stored['id']];

        foreach ($table->columns as $column) {
            if ($column->name !== 'id' && ! self::isComputed($column->type)) {
                $values[$column->name] = self::toGrid($column, $stored[$column->name] ?? null);
            }
        }

        return $values;
    }

    private static function storageOf(string $type): string
    {
        return self::STORAGE[$type] ?? throw new InvalidArgumentException("No column is of kind \"{$type}\".");
    }

    private static function assertSafe(string $name): string
    {
        if (! preg_match(self::SAFE_NAME, $name) || in_array($name, self::RESERVED, true)) {
            throw new InvalidArgumentException("\"{$name}\" cannot be used as a column name.");
        }

        return $name;
    }
}
