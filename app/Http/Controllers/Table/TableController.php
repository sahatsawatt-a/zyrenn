<?php

namespace App\Http\Controllers\Table;

use App\Events\TableChanged;
use App\Http\Controllers\Concerns\BrowsesFolders;
use App\Http\Controllers\Controller;
use App\Models\Table\Table;
use App\Models\Table\TableColumn;
use App\Models\Table\TableFolder;
use App\Support\Formula\FormulaError;
use App\Support\Live\Live;
use App\Support\Table\SavedViews;
use App\Support\Table\TableFormats;
use App\Support\Table\TableFormulas;
use App\Support\Table\TableLooks;
use App\Support\Table\TableStorage;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class TableController extends Controller
{
    use BrowsesFolders;

    /**
     * Browse a folder of the user's or the project's tables (the top level
     * when none is given), or search every folder when there is a query.
     */
    public function index(Request $request): Response
    {
        // Every listed table's rows counted together, not one statement each
        /** @var array<int, int> $rows */
        $rows = [];

        return $this->browse(
            $request,
            'tables/Index',
            'tables',
            $this->owner($request)->tables()->withCount('columns'),
            ['title'],
            function (Table $table) use (&$rows) {
                return [
                    // The id column is always there; the ones the user added are what count
                    'columns' => max(0, $table->columns_count - 1),
                    'rows' => $rows[$table->id] ?? 0,
                ];
            },
            function (Collection $tables) use (&$rows) {
                $rows = TableStorage::counts($tables);
            },
        );
    }

    /**
     * Create a blank table, in a folder when one is given, and open it.
     */
    public function store(Request $request): RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');

        $request->validate([
            'folder' => ['nullable', 'string', self::ownFolder($owner)],
        ]);

        $table = DB::transaction(function () use ($owner, $request) {
            $table = (new Table)->ownedBy($owner, $request->user());
            $table->folder_id = self::folderId($request->input('folder'));
            $table->save();

            TableStorage::create($table);

            return $table;
        });

        return to_route('tables.show', $table);
    }

    /**
     * Show the table: its columns, and every row.
     */
    public function show(Request $request, Table $table): Response
    {
        Gate::authorize('view', $table);

        return Inertia::render('tables/Show', [
            'table' => $table->only(['ref_id', 'title', 'density', 'updated_at']),
            'parameters' => $table->parameters ?? [],
            'columns' => $table->columns->map(fn (TableColumn $column) => $column->toGrid())->values(),
            'rows' => TableStorage::rows($table),
            // Who a "user" column can name: the project's members, or on one's own table, oneself
            'people' => $table->project_id !== null
                ? $table->project->members()->orderBy('name')->pluck('name')
                : [$table->user->name],
            'breadcrumbs' => self::crumbs($table->folder),
            // How this person last looked at it: the grid, or one of the views
            'look' => TableLooks::of($request->user(), $table),
            // Its colour rules, the same for everyone who may see it
            'formats' => TableFormats::of($table),
            // Its saved views, shared with everyone who may see it
            'views' => SavedViews::of($table),
        ]);
    }

    /**
     * Remember how the person is looking at the table: theirs alone, so
     * anyone who may see it may choose.
     */
    public function look(Request $request, Table $table): JsonResponse
    {
        Gate::authorize('view', $table);

        $validated = $request->validate([
            'view' => ['required', Rule::in(TableLooks::VIEWS)],
            'options' => ['present', 'array:'.implode(',', [...TableLooks::USES, 'y', 'chart', 'sum'])],
            ...array_combine(
                array_map(fn (string $use) => 'options.'.$use, TableLooks::USES),
                array_fill(0, count(TableLooks::USES), ['nullable', 'string', 'max:64']),
            ),
            'options.y' => ['nullable', 'array', 'max:8'],
            'options.y.*' => ['string', 'max:64'],
            'options.chart' => ['nullable', Rule::in(['bar', 'line', 'pie'])],
            'options.sum' => ['nullable', Rule::in(['sum', 'avg', 'count'])],
        ]);

        TableLooks::keep($request->user(), $table, $validated['view'], array_filter($validated['options'], fn (mixed $value) => $value !== null && $value !== ''));

        return response()->json(TableLooks::of($request->user(), $table));
    }

    /**
     * Rename the table, change how it is drawn, or move it to another folder.
     */
    public function update(Request $request, Table $table): JsonResponse|RedirectResponse
    {
        Gate::authorize('update', $table);

        $validated = $request->validate([
            'title' => ['sometimes', 'nullable', 'string', 'max:255'],
            'density' => ['sometimes', Rule::in(Table::DENSITIES)],
            'folder' => ['sometimes', 'nullable', 'string', self::ownFolder($table->owner())],
            'parameters' => ['sometimes', 'array', 'max:'.TableFormulas::MAX_PARAMETERS],
            'parameters.*.name' => ['required', 'string', 'max:40'],
            'parameters.*.value' => ['present'],
            'format_rules' => ['sometimes', 'array', 'max:'.TableFormats::MOST_RULES],
            'format_rules.*.id' => ['required', 'string', 'max:64'],
            'format_rules.*.column' => ['required', 'string', 'max:64'],
            'format_rules.*.condition' => ['required', Rule::in(TableFormats::CONDITIONS)],
            'format_rules.*.value' => ['nullable', 'string', 'max:200'],
            'format_rules.*.upTo' => ['nullable', 'string', 'max:200'],
            'format_rules.*.tone' => ['required', Rule::in(TableFormats::TONES)],
            'format_rules.*.scope' => ['required', Rule::in(TableFormats::SCOPES)],
        ]);

        if (array_key_exists('format_rules', $validated)) {
            $table->format_rules = TableFormats::clean($table, array_values($validated['format_rules']));
            unset($validated['format_rules']);
        }

        if (array_key_exists('parameters', $validated)) {
            try {
                $table->parameters = TableFormulas::cleanParameters($table, array_values($validated['parameters']));
            } catch (FormulaError $problem) {
                throw ValidationException::withMessages(['parameters' => $problem->getMessage()]);
            }

            unset($validated['parameters']);
        }

        if (array_key_exists('title', $validated)) {
            $validated['title'] = (string) $validated['title'];
        }

        if (array_key_exists('folder', $validated)) {
            $table->folder_id = self::folderId($validated['folder']);
            unset($validated['folder']);
        }

        $table->fill($validated);
        $looksDifferent = $table->isDirty(['title', 'density']);
        $reworked = $table->isDirty('parameters');
        $recoloured = $table->isDirty('format_rules');
        $table->save();

        if ($looksDifferent) {
            Live::tell(new TableChanged($table, 'table', $table->only(['title', 'density'])));
        }

        // Every formula may come out differently; others load the table again
        if ($reworked) {
            Live::tell(new TableChanged($table, 'reload'));
        }

        if ($recoloured) {
            Live::tell(new TableChanged($table, 'formats'));
        }

        // The grid saves with fetch; the tables list moves tables through Inertia
        if (! $request->expectsJson()) {
            return back();
        }

        return response()->json(['updated_at' => $table->updated_at]);
    }

    /**
     * Delete the table, and every row in it.
     */
    public function destroy(Table $table): RedirectResponse
    {
        Gate::authorize('delete', $table);

        return self::deleted($table, 'tables.index', __('Table deleted.'));
    }

    protected static function folderModel(): string
    {
        return TableFolder::class;
    }
}
