<?php

namespace App\Support\Design;

use App\Models\Design\Design;
use App\Models\Table\Table;
use App\Models\User;
use App\Support\Table\RowValues;
use App\Support\Table\TableStorage;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * A design's bill of materials kept as a table (#151), beside the design,
 * where its prices and links are filled in: each part, its size, whether
 * it is bought or made, how many, a unit price, the total, a link. Kept
 * again, the rows follow the design and the prices and links typed in stay
 * with their part and size.
 */
final class BillTable
{
    /** @var list<array{label: string, type: string, choices?: list<string>, expression?: string, summary?: string}> */
    private const COLUMNS = [
        ['label' => 'Part', 'type' => 'varchar'],
        ['label' => 'Size', 'type' => 'varchar'],
        ['label' => 'Kind', 'type' => 'select', 'choices' => ['Buy', 'Make']],
        ['label' => 'Count', 'type' => 'integer', 'summary' => 'sum'],
        ['label' => 'Unit price', 'type' => 'currency'],
        ['label' => 'Total', 'type' => 'formula', 'expression' => '[Count] * [Unit price]', 'summary' => 'sum'],
        ['label' => 'Link', 'type' => 'url'],
    ];

    /** The table's title for a design. */
    public static function titleOf(Design $design): string
    {
        return Str::limit(($design->title ?: __('Untitled design')).': '.__('bill of materials'), 250, '');
    }

    /**
     * The design's bill kept as its table, made the first time.
     *
     * @param  list<array{part: string, size?: string|null, kind: string, count: int}>  $rows
     */
    public static function keep(Design $design, User $by, array $rows): Table
    {
        $owner = $design->owner();
        $title = self::titleOf($design);

        return DB::transaction(function () use ($owner, $by, $title, $rows) {
            $table = Table::query()->of($owner)->where('title', $title)->first();

            if (! $table) {
                $table = (new Table(['title' => $title]))->ownedBy($owner, $by);
                $table->save();
                TableStorage::create($table);

                foreach (self::COLUMNS as $column) {
                    TableStorage::newColumn($table, [
                        'label' => $column['label'],
                        'type' => $column['type'],
                        'options_meta' => array_filter([
                            'options' => isset($column['choices']) ? RowValues::options($column['choices']) : null,
                            'expression' => $column['expression'] ?? null,
                            'summary' => $column['summary'] ?? null,
                        ], fn ($value) => $value !== null),
                    ]);
                    $table->unsetRelation('columns');
                }
            }

            $names = $table->columns()->get()->pluck('name', 'label');
            $key = fn (mixed $part, mixed $size) => mb_strtolower(trim((string) $part).'|'.trim((string) $size));

            // What was typed in by hand, kept by part and size
            $kept = [];
            $ids = [];

            foreach (TableStorage::rows($table) as $row) {
                $ids[] = (int) $row['id'];
                $kept[$key($row[$names['Part']] ?? '', $row[$names['Size']] ?? '')] = [
                    'Unit price' => $row[$names['Unit price']] ?? null,
                    'Link' => $row[$names['Link']] ?? null,
                ];
            }

            if ($ids !== []) {
                TableStorage::deleteRows($table, $ids);
            }

            foreach ($rows as $row) {
                // By label, as an agent writes a row: a choice by its words
                TableStorage::insertRow($table, RowValues::of($table, array_filter([
                    'Part' => $row['part'],
                    'Size' => $row['size'] ?? '',
                    'Kind' => $row['kind'],
                    'Count' => $row['count'],
                    ...($kept[$key($row['part'], $row['size'] ?? '')] ?? []),
                ], fn ($value) => $value !== null)));
            }

            return $table->refresh();
        });
    }
}
