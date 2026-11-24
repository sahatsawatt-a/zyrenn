<?php

namespace App\Http\Controllers\Concerns;

use App\Models\Design\Design;
use App\Models\Exercise\Exercise;
use App\Models\Folder;
use App\Models\Map\Trip;
use App\Models\Music\Song;
use App\Models\Note\Note;
use App\Models\Owner;
use App\Models\Project;
use App\Models\Table\Table;
use App\Models\Workflow\Workflow;
use App\Support\Folders;
use App\Support\ListSorts;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Exists;
use Inertia\Inertia;
use Inertia\Response;

/**
 * A list of titled things kept in folders -- notes, boards, tables: browsing a
 * folder, searching all of them, sorting, and "edited lately". The controller
 * says which folders it uses; its index says what to show of each thing.
 */
trait BrowsesFolders
{
    use ActsForOwner;

    /**
     * How a list can be sorted: key => [column, direction].
     *
     * @var array<string, array{string, 'asc'|'desc'}>
     */
    private static array $sorts = [
        'edited' => ['updated_at', 'desc'],
        'created' => ['created_at', 'desc'],
        'title' => ['title', 'asc'],
        // Each the other way round
        'edited_oldest' => ['updated_at', 'asc'],
        'created_oldest' => ['created_at', 'asc'],
        'title_desc' => ['title', 'desc'],
    ];

    /**
     * How far back the "edited" filter reaches, in days (0 = since midnight).
     *
     * @var array<string, int>
     */
    private static array $edited = ['today' => 0, 'week' => 7, 'month' => 30];

    /**
     * Whether these things can be kept in an order someone sets (notes): the
     * list then offers "Own order".
     */
    protected static function orderable(): bool
    {
        return false;
    }

    /**
     * Whether a folder of them is kept in such an order: it then lists that
     * way, unless the person looking chose another.
     */
    protected static function orderedHere(Owner $owner, ?Folder $folder): bool
    {
        return false;
    }

    /**
     * The kind of folder these things are kept in.
     *
     * @return class-string<Folder>
     */
    abstract protected static function folderModel(): string;

    /**
     * Browse a folder of an owner's things (the top level when none is given),
     * or search every folder when there is a query.
     *
     * @template TItem of Model
     *
     * @param  HasMany<TItem, covariant Model&Owner>  $items  the owner's things, with whatever they need loaded
     * @param  list<string>  $searchIn  the columns a search looks in
     * @param  Closure(TItem, string): array<string, mixed>  $describe  what the list shows of a thing beyond its
     *                                                                  title and dates, given the search ('' when none)
     * @param  (Closure(Collection<int, TItem>): void)|null  $prepare  given every thing found before any is
     *                                                                 described, to read for all at once what each needs
     */
    protected function browse(Request $request, string $page, string $key, HasMany $items, array $searchIn, Closure $describe, ?Closure $prepare = null): Response
    {
        $owner = $items->getParent();
        // Their own order, where this kind has one: by place, the rest after
        $orderable = static::orderable();
        $sorts = [...self::$sorts, ...($orderable ? ['order' => ['position', 'asc']] : [])];

        $filters = $request->validate([
            'folder' => ['nullable', 'string'],
            'q' => ['nullable', 'string', 'max:255'],
            'sort' => ['nullable', Rule::in(array_keys($sorts))],
            'edited' => ['nullable', Rule::in(array_keys(self::$edited))],
        ]);

        $folder = Folders::open(static::folderModel(), $owner, $filters['folder'] ?? null);
        $query = trim($filters['q'] ?? '');
        $searching = $query !== '';
        $ordered = $orderable && static::orderedHere($owner, $folder);
        // Each folder stays in the order this person last put it in; one kept
        // in order shows it, unless they chose otherwise
        $sort = ListSorts::settle($request->user(), static::folderModel(), $owner, $folder, $filters['sort'] ?? null, array_keys($sorts), $ordered ? 'order' : 'edited');
        $edited = $filters['edited'] ?? null;
        [$column, $direction] = $sorts[$sort];

        $allFolders = Folders::all(static::folderModel(), $owner);
        $paths = static::folderModel()::pathsById($allFolders);

        if ($searching) {
            $items->where(function (Builder $match) use ($searchIn, $query) {
                foreach ($searchIn as $searchable) {
                    $match->orWhereLike($searchable, "%{$query}%");
                }
            });
        } else {
            $items->where('folder_id', $folder?->id);
        }

        if ($edited !== null) {
            $days = self::$edited[$edited];
            $items->where('updated_at', '>=', $days === 0 ? now()->startOfDay() : now()->subDays($days));
        }

        // In a project, say who changed each one last; one's own are all one's own
        $shared = $owner instanceof Project;

        if ($shared) {
            $items->with('editor:id,name');
        }

        if ($sort === 'order') {
            $items->orderByRaw('position is null')->orderBy('position')->orderByDesc('updated_at');
        } else {
            $items->orderBy($column, $direction);
        }

        $found = $items->orderByDesc('id')->get();

        if ($prepare !== null) {
            $prepare($found);
        }

        $found = $found
            ->map(fn ($thing) => [
                'ref_id' => $thing->getAttribute('ref_id'),
                'title' => $thing->getAttribute('title'),
                ...$describe($thing, $query),
                'updated_at' => $thing->getAttribute('updated_at'),
                'created_at' => $thing->getAttribute('created_at'),
                ...($shared ? ['edited_by' => $thing->getRelationValue('editor')?->getAttribute('name')] : []),
                // Search results come from every folder, so say where each one lives
                ...($searching ? ['path' => $paths[$thing->getAttribute('folder_id')] ?? null] : []),
            ]);

        return Inertia::render($page, [
            'folder' => $folder?->only(['ref_id', 'name']),
            'breadcrumbs' => Folders::crumbs($folder),
            'folders' => Folders::listed($allFolders, $folder, $query, $paths, hide: $edited !== null),
            $key => $found,
            'filters' => ['q' => $query, 'sort' => $sort, 'edited' => $edited],
            // Can be put in an order of its own, and is
            'order' => $orderable ? ['ordered' => $ordered] : null,
            'allFolders' => fn () => static::folderModel()::paths($allFolders),
        ]);
    }

    /**
     * The owner's newest hundred, those whose title has the words when the
     * picker searches, for choosing one to show somewhere else -- in a note:
     * each its ref_id, title, what $also says of it, and when it was changed.
     *
     * @template TItem of Model
     *
     * @param  Closure(Owner): HasMany<TItem, covariant Model&Owner>  $things
     * @param  list<string>  $columns  what $also reads of each, beside those
     * @param  (Closure(TItem): array<string, mixed>)|null  $also
     */
    protected function picker(Request $request, string $key, Closure $things, array $columns = [], ?Closure $also = null): JsonResponse
    {
        $request->validate(['q' => ['nullable', 'string', 'max:255']]);

        $query = $things($this->owner($request));

        if ($request->filled('q')) {
            $query->whereLike('title', '%'.$request->string('q').'%');
        }

        $found = $query->latest('updated_at')->limit(100)->get([...$columns, 'ref_id', 'title', 'updated_at']);

        return response()->json([
            $key => $found->map(fn ($thing) => [
                'ref_id' => $thing->getAttribute('ref_id'),
                'title' => $thing->getAttribute('title'),
                ...($also ? $also($thing) : []),
                'updated_at' => $thing->getAttribute('updated_at')?->toIso8601String(),
            ]),
        ]);
    }

    /**
     * One of them deleted, and back to the folder it was in, saying so.
     */
    protected static function deleted(Note|Table|Trip|Design|Song|Workflow|Exercise $thing, string $index, string $message): RedirectResponse
    {
        $owner = $thing->owner();
        $folder = $thing->folder;
        $thing->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => $message]);

        return redirect(self::ownerRoute($owner, $index, $folder ? ['folder' => $folder->ref_id] : []));
    }

    /**
     * A folder ref_id that belongs to the owner.
     */
    protected static function ownFolder(Owner $owner): Exists
    {
        return Folders::rule(static::folderModel(), $owner);
    }

    /**
     * The id of a folder given by ref_id, already validated as the owner's.
     */
    protected static function folderId(?string $refId): ?int
    {
        return Folders::idOf(static::folderModel(), $refId);
    }

    /**
     * The path from the top level down to the folder, for breadcrumbs.
     *
     * @return list<array{ref_id: string, name: string}>
     */
    protected static function crumbs(?Folder $folder): array
    {
        return Folders::crumbs($folder);
    }
}
