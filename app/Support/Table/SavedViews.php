<?php

namespace App\Support\Table;

use App\Models\Table\Table;
use App\Models\Table\TableSavedView;
use Illuminate\Validation\Rule;

/**
 * A table's saved views: what each holds -- its filters and how they join, its
 * sort, the columns it hides, and how it is drawn -- and how the page reads
 * them. A setting naming a column since taken away is left out where the view
 * is applied (features/tables/lib/savedViews.ts), which also has to manage it
 * for a column taken away while the page is open.
 *
 * @phpstan-type View array{ref_id: string, name: string, is_default: bool, settings: array<string, mixed>}
 */
final class SavedViews
{
    public const MOST = 50;

    /** The tests a filter can make, as the Filter box offers them. */
    public const OPERATORS = ['contains', 'not_contains', 'equals', 'not_equals', 'is_empty', 'is_not_empty', 'gt', 'lt'];

    /**
     * The views of a table, in the order they were made.
     *
     * @return list<View>
     */
    public static function of(Table $table): array
    {
        return array_values($table->views()->get()->map(fn (TableSavedView $view) => [
            'ref_id' => $view->ref_id,
            'name' => $view->name,
            'is_default' => $view->is_default,
            'settings' => $view->settings,
        ])->all());
    }

    /**
     * How the settings a view is sent with must look.
     *
     * @return array<string, mixed>
     */
    public static function rules(string $at = 'settings'): array
    {
        $condition = fn (string $list) => [
            "$list" => ['present', 'array', 'max:50'],
            "$list.*.id" => ['required', 'string', 'max:64'],
            "$list.*.column" => ['present', 'nullable', 'string', 'max:64'],
            "$list.*.operator" => ['required', Rule::in(self::OPERATORS)],
            "$list.*.value" => ['nullable', 'string', 'max:500'],
        ];

        return [
            "$at" => ['required', 'array'],
            ...$condition("$at.filters"),
            "$at.match" => ['required', Rule::in(['and', 'or'])],
            "$at.groups" => ['present', 'array', 'max:20'],
            "$at.groups.*.id" => ['required', 'string', 'max:64'],
            "$at.groups.*.match" => ['required', Rule::in(['and', 'or'])],
            ...$condition("$at.groups.*.filters"),
            "$at.sort" => ['present', 'nullable', 'array'],
            "$at.sort.column" => ['required_with:'.$at.'.sort', 'string', 'max:64'],
            "$at.sort.direction" => ['required_with:'.$at.'.sort', Rule::in(['asc', 'desc'])],
            "$at.hidden" => ['present', 'array', 'max:500'],
            "$at.hidden.*" => ['string', 'max:64'],
            "$at.view" => ['required', Rule::in(TableLooks::VIEWS)],
            "$at.options" => ['present', 'array:'.implode(',', [...TableLooks::USES, 'y', 'chart', 'sum'])],
            ...array_combine(
                array_map(fn (string $use) => "$at.options.$use", TableLooks::USES),
                array_fill(0, count(TableLooks::USES), ['nullable', 'string', 'max:64']),
            ),
            "$at.options.y" => ['nullable', 'array', 'max:8'],
            "$at.options.y.*" => ['string', 'max:64'],
            "$at.options.chart" => ['nullable', Rule::in(['bar', 'line', 'pie'])],
            "$at.options.sum" => ['nullable', Rule::in(['sum', 'avg', 'count'])],
        ];
    }

    /** Whether the table already has a view of this name, whatever the case. */
    public static function named(Table $table, string $name, ?TableSavedView $besides = null): bool
    {
        return $table->views()
            ->whereRaw('lower(name) = ?', [mb_strtolower($name)])
            ->when($besides, fn ($query) => $query->whereKeyNot($besides->getKey()))
            ->exists();
    }
}
