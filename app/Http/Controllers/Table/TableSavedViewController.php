<?php

namespace App\Http\Controllers\Table;

use App\Events\TableChanged;
use App\Http\Controllers\Controller;
use App\Models\Table\Table;
use App\Models\Table\TableSavedView;
use App\Support\Live\Live;
use App\Support\Table\SavedViews;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * A table's saved views, changed by those who may change the table; anyone who
 * may see it gets them with its page. Each answer is the whole list as it now is.
 */
class TableSavedViewController extends Controller
{
    public function store(Request $request, Table $table): JsonResponse
    {
        Gate::authorize('update', $table);

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            ...SavedViews::rules(),
        ]);

        if ($table->views()->count() >= SavedViews::MOST) {
            throw ValidationException::withMessages(['name' => __('A table can keep :most views.', ['most' => SavedViews::MOST])]);
        }

        $this->refuseSameName($table, $validated['name']);

        $table->views()->create(['name' => trim($validated['name']), 'settings' => $validated['settings']]);

        return $this->answer($table, 201);
    }

    /**
     * Rename it, put what is on the screen in it, or make it what the table opens on.
     */
    public function update(Request $request, Table $table, TableSavedView $view): JsonResponse
    {
        Gate::authorize('update', $table);

        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:120'],
            'is_default' => ['sometimes', 'boolean'],
            ...($request->has('settings') ? SavedViews::rules() : []),
        ]);

        if (isset($validated['name'])) {
            $this->refuseSameName($table, $validated['name'], $view);
            $validated['name'] = trim($validated['name']);
        }

        DB::transaction(function () use ($table, $view, $validated) {
            if (($validated['is_default'] ?? false) === true) {
                $table->views()->whereKeyNot($view->getKey())->update(['is_default' => false]);
            }

            $view->update($validated);
        });

        return $this->answer($table);
    }

    public function destroy(Table $table, TableSavedView $view): JsonResponse
    {
        Gate::authorize('update', $table);

        $view->delete();

        return $this->answer($table);
    }

    private function refuseSameName(Table $table, string $name, ?TableSavedView $besides = null): void
    {
        if (SavedViews::named($table, trim($name), $besides)) {
            throw ValidationException::withMessages(['name' => __('This table already has a view called ":name".', ['name' => trim($name)])]);
        }
    }

    private function answer(Table $table, int $status = 200): JsonResponse
    {
        Live::tell(new TableChanged($table, 'views'));

        return response()->json(['views' => SavedViews::of($table)], $status);
    }
}
