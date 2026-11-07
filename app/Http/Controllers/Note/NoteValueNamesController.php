<?php

namespace App\Http\Controllers\Note;

use App\Http\Controllers\Controller;
use App\Models\Map\Trip;
use App\Models\Note\Note;
use App\Models\Table\Table;
use App\Models\Table\TableColumn;
use App\Support\Formula\Functions;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Gate;

/**
 * What a note's live values can name, for the box they are written in: the
 * tables (with their columns) and trips of the note's owner -- the ones
 * table("…") and trip("…") reach -- most recently changed first, and the
 * functions a formula can call.
 */
class NoteValueNamesController extends Controller
{
    /** How many tables, and how many trips, are offered. */
    public const MOST = 60;

    public function __invoke(Note $note): JsonResponse
    {
        Gate::authorize('view', $note);

        $owner = $note->owner();
        // One with no title can't be named in a formula, so it isn't offered
        $titled = "trim(coalesce(title, '')) <> ''";

        return response()->json([
            'tables' => $owner->tables()->whereRaw($titled)->with('columns')->latest('updated_at')->limit(self::MOST)->get()
                ->map(fn (Table $table) => [
                    'title' => $table->title,
                    'columns' => $table->columns->map(fn (TableColumn $column) => [
                        'name' => $column->name,
                        'label' => $column->label,
                        'type' => $column->type,
                        'primary' => (bool) $column->is_primary,
                    ])->values(),
                ])->values(),
            'trips' => $owner->trips()->whereRaw($titled)->latest('updated_at')->limit(self::MOST)->get(['id', 'title', 'content'])
                ->map(fn (Trip $trip) => [
                    'title' => $trip->title,
                    'days' => count(is_array($trip->content['days'] ?? null) ? $trip->content['days'] : []),
                ])->values(),
            'functions' => Functions::SIGNATURES,
        ]);
    }
}
