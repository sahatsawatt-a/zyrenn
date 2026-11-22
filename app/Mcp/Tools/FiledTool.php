<?php

namespace App\Mcp\Tools;

use App\Models\Folder;
use App\Models\Owner;
use App\Models\User;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\JsonSchema\Types\Type;
use Illuminate\Support\Str;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;

/**
 * Base for the tools about one kind of titled thing kept in folders -- notes,
 * boards, tables. A kind says what it is called, where the user keeps them,
 * and what it shows of one; finding one, naming its folder and summing it up
 * are the same for all of them. The list, list-folders, get and delete tools
 * are shared outright, in Concerns.
 *
 * @template TFolder of Folder
 * @template TThing of Model
 *
 * @extends ScopedTool<TFolder>
 */
abstract class FiledTool extends ScopedTool
{
    /**
     * What one of them is called, e.g. "board".
     */
    abstract protected function noun(): string;

    /**
     * The owner's things of this kind.
     *
     * @return HasMany<TThing, covariant Model&Owner>
     */
    abstract protected function things(Owner $owner): HasMany;

    /**
     * The columns a search looks in, with what each is called, e.g. ['title' => 'title'].
     *
     * @return array<string, string>
     */
    abstract protected function searchIn(): array;

    /**
     * What a list says of one beyond its title, folder and dates.
     *
     * @param  TThing  $thing
     * @return array<string, mixed>
     */
    protected function details(Model $thing): array
    {
        return [];
    }

    protected function plural(): string
    {
        return Str::plural($this->noun());
    }

    /**
     * The tool that lists this kind's folders, e.g. "list-board-folders".
     */
    protected function folderTool(): string
    {
        return "list-{$this->noun()}-folders";
    }

    /**
     * @return TThing|null
     */
    protected function find(Owner $owner, string $refId): ?Model
    {
        return $this->things($owner)->getQuery()->where('ref_id', $refId)->first();
    }

    protected function notFound(string $refId): Response
    {
        return Response::error(Str::ucfirst($this->noun())." {$refId} was not found.");
    }

    /**
     * The one a tool asks for by its "ref_id" alone, among whose the call is
     * about -- one it changes, when `$changes` -- or the answer that it isn't
     * there. Whose it is comes first, then the ref_id, so a call wrong in
     * both hears of the project.
     *
     * @return TThing|Response
     */
    protected function asked(Request $request, bool $changes = false): Model|Response
    {
        $owner = $this->targetOwner($request, $changes);
        $refId = $request->validate(['ref_id' => ['required', 'string', 'max:16']])['ref_id'];

        return $this->find($owner, $refId) ?? $this->notFound($refId);
    }

    /**
     * Schema for the reference argument of a tool about one of them.
     */
    protected function refIdArgument(JsonSchema $schema): Type
    {
        return $schema->string()->description("The {$this->noun()}'s ref_id (shown on its page, e.g. \"k3x9m2p7qa\").")->required();
    }

    /**
     * Schema for the folder an update moves one to.
     */
    protected function moveArgument(JsonSchema $schema): Type
    {
        return $this->folderArgument($schema, "Move the {$this->noun()} to this folder; folders that don't exist yet are created.");
    }

    /**
     * The rules an update starts with: which one, and its new title and
     * folder when they change.
     *
     * @return array<string, list<string>>
     */
    protected function updateRules(): array
    {
        return [
            'ref_id' => ['required', 'string', 'max:16'],
            'title' => ['sometimes', 'string', 'max:255'],
            'folder' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ];
    }

    /**
     * Moves one to the folder an update names, made along with any missing
     * on the way ("" or null: the top level) -- when it names one. Not saved
     * yet.
     *
     * @param  TThing  $thing
     * @param  array<string, mixed>  $validated
     */
    protected function refile(Model $thing, Owner $owner, array $validated, User $by): void
    {
        if (array_key_exists('folder', $validated)) {
            $thing->setAttribute('folder_id', $this->ensureFolderAt($owner, $validated['folder'] ?? '', $by)?->getKey());
        }
    }

    /**
     * Every folder's path, e.g. "KT Plan/Lakeshore", keyed by id.
     *
     * @return array<int, string>
     */
    protected function folderPaths(Owner $owner): array
    {
        return $this->folders($owner)->getRelated()::pathsById($this->folders($owner)->get(['id', 'parent_id', 'name']), '/');
    }

    /**
     * The folder one is kept in, as a path, or null at the top level.
     *
     * @param  TThing  $thing
     * @param  array<int, string>|null  $paths  folder paths by id, when listing many
     */
    protected function folderPath(Model $thing, ?array $paths = null): ?string
    {
        $folderId = $thing->getAttribute('folder_id');

        if ($folderId === null) {
            return null;
        }

        if (isset($paths[$folderId])) {
            return $paths[$folderId];
        }

        $folder = $thing->getRelationValue('folder');

        return $folder instanceof Folder
            ? implode('/', array_map(fn (Folder $step) => $step->name, $folder->ancestry()))
            : null;
    }

    /**
     * What create and update answer with: which one it is and where, not all
     * of it again -- a big note or board would cost as much to hear back as it
     * did to send. get-note, get-board and get-table read it.
     *
     * @param  TThing  $thing
     * @param  array<string, mixed>  $also  what this change in particular made, e.g. new ids
     * @return array<string, mixed>
     */
    protected function answer(Model $thing, array $also = []): array
    {
        return [...$this->summary($thing), ...$also];
    }

    /**
     * @param  TThing  $thing
     * @param  array<int, string>|null  $paths  folder paths by id, when listing many
     * @return array<string, mixed>
     */
    protected function summary(Model $thing, ?array $paths = null): array
    {
        return [
            'ref_id' => $thing->getAttribute('ref_id'),
            'user_id' => $thing->getAttribute('user_id'),
            // The ref_id of the project it is shared in; null when it is the user's own
            'project' => $thing->getAttribute('project_id') !== null ? $thing->getRelationValue('project')?->ref_id : null,
            'title' => $thing->getAttribute('title'),
            'folder' => $this->folderPath($thing, $paths),
            ...$this->details($thing),
            'updated_at' => $thing->getAttribute('updated_at')?->toIso8601String(),
            'url' => $this->urlOf($thing),
        ];
    }

    /**
     * Where the thing is opened in the app.
     *
     * @param  TThing  $thing
     */
    protected function urlOf(Model $thing): string
    {
        return route("{$this->plural()}.show", $thing);
    }
}
