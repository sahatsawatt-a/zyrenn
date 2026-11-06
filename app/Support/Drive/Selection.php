<?php

namespace App\Support\Drive;

use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Owner;
use App\Models\Project;
use App\Models\User;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * Several files and folders of one Drive chosen at once (#138): moved, put in
 * the trash, put back, let go of for good or zipped together, each one checked
 * on its own. What can't be done to one is left out and said, not a reason to
 * do nothing; and what was done can be undone in one step, by the token the
 * answer gives (`undo`), for UNDO_MINUTES.
 */
final class Selection
{
    /** The most files and folders one request takes. */
    public const MAX = 500;

    /** How long an action can be undone. */
    public const UNDO_MINUTES = 60;

    /** Why one was left out, in a sentence's words. */
    private const WHY = [
        'look' => 'you can only look at them',
        'gone' => 'they aren’t in this Drive any more',
    ];

    /** @var array<string, int> how many were left out, by why */
    private array $skipped = [];

    /**
     * @param  Collection<int, DriveFile>  $files
     * @param  Collection<int, DriveFolder>  $folders
     */
    private function __construct(
        private readonly Owner $owner,
        private readonly User $by,
        public Collection $files,
        public Collection $folders,
    ) {}

    /**
     * The request's rules: ref_ids of files and of folders, together at most MAX.
     *
     * @return array<string, list<string>>
     */
    public static function rules(): array
    {
        return [
            'files' => ['array', 'max:'.self::MAX],
            'files.*' => ['string', 'max:32'],
            'folders' => ['array', 'max:'.self::MAX],
            'folders.*' => ['string', 'max:32'],
        ];
    }

    /**
     * The files and folders asked for, in the owner's Drive, those $by may
     * `$ability` kept and the rest counted as left out. `$trashed`: files in
     * the trash rather than out of it.
     *
     * @param  array{files?: list<string>, folders?: list<string>}  $asked
     */
    public static function of(Owner $owner, User $by, array $asked, string $ability, bool $trashed = false): self
    {
        $fileRefs = array_values(array_unique($asked['files'] ?? []));
        $folderRefs = array_values(array_unique($asked['folders'] ?? []));

        if ($fileRefs === [] && $folderRefs === []) {
            throw ValidationException::withMessages(['files' => __('Choose at least one file or folder.')]);
        }

        if (count($fileRefs) + count($folderRefs) > self::MAX) {
            throw ValidationException::withMessages(['files' => __('At most :max at a time.', ['max' => self::MAX])]);
        }

        $files = $owner->driveFiles()
            ->when($trashed, fn ($query) => $query->onlyTrashed())
            ->whereIn('ref_id', $fileRefs)
            ->get();
        $folders = $trashed || $folderRefs === []
            ? new Collection
            : $owner->driveFolders()->whereIn('ref_id', $folderRefs)->get();

        $selection = new self($owner, $by, new Collection, new Collection);
        $selection->leftOut('gone', count($fileRefs) - $files->count() + ($trashed ? 0 : count($folderRefs) - $folders->count()));
        // Folders aren't kept in the trash: only files are chosen there
        $selection->leftOut('gone', $trashed ? count($folderRefs) : 0);

        $selection->files = $files->filter(fn (DriveFile $file) => $selection->may($ability, $file))->values();
        $selection->folders = $folders->filter(fn (DriveFolder $folder) => $selection->may($ability, $folder))->values();

        return $selection;
    }

    private function may(string $ability, DriveFile|DriveFolder $thing): bool
    {
        if (Gate::forUser($this->by)->allows($ability, $thing)) {
            return true;
        }

        $this->leftOut('look', 1);

        return false;
    }

    private function leftOut(string $why, int $count): void
    {
        if ($count > 0) {
            $this->skipped[$why] = ($this->skipped[$why] ?? 0) + $count;
        }
    }

    /** Nothing chosen could be done, and all for want of the right to. */
    public function refused(): bool
    {
        return $this->files->isEmpty() && $this->folders->isEmpty() && isset($this->skipped['look']);
    }

    public function count(): int
    {
        return $this->files->count() + $this->folders->count();
    }

    // ------------------------------------------------------------- Moving

    /**
     * Into one folder, or to the top. A folder chosen can't go into itself or
     * one inside it: the whole move is refused, as nothing chosen should be
     * moved halfway.
     *
     * @return array<string, mixed>
     */
    public function moveTo(?DriveFolder $to): array
    {
        if ($to !== null) {
            foreach ($this->folders as $folder) {
                if (in_array($to->id, $folder->subtreeIds(), true)) {
                    throw ValidationException::withMessages(['to' => $to->is($folder)
                        ? __('“:to” is one of those chosen: a folder can’t go into itself.', ['to' => $to->name])
                        : __('“:to” is inside “:folder”, one of those chosen: a folder can’t go into itself.', ['to' => $to->name, 'folder' => $folder->name])]);
                }
            }
        }

        $was = ['files' => [], 'folders' => []];

        DB::transaction(function () use ($to, &$was) {
            foreach ($this->files as $file) {
                $was['files'][$file->id] = $file->folder_id;
                $file->folder_id = $to?->id;
                $file->save();
            }

            foreach ($this->folders as $folder) {
                $was['folders'][$folder->id] = $folder->parent_id;
                $folder->parent_id = $to?->id;
                $folder->save();
            }
        });

        return $this->answer(
            __('Moved :count to “:to”.', ['count' => $this->counted(), 'to' => $to->name ?? __('Drive')]),
            $this->count() ? $this->token('move', $was) : null,
        );
    }

    // ------------------------------------------------------- To the trash

    /**
     * Files into the trash; a folder goes for good, as one deleted alone does,
     * with what is in it into the trash. Undone, each folder is made again
     * with its name and its link, and each file goes back into it.
     *
     * @return array<string, mixed>
     */
    public function trash(): array
    {
        $chosen = $this->folders->keyBy('id');
        // A folder inside another one chosen goes with that one
        $tops = $this->folders->filter(function (DriveFolder $folder) use ($chosen) {
            for ($up = $folder->parent; $up !== null; $up = $up->parent) {
                if ($chosen->has($up->id)) {
                    return false;
                }
            }

            return true;
        });

        $was = ['folders' => [], 'files' => []];

        DB::transaction(function () use ($tops, &$was) {
            foreach ($tops as $top) {
                $ids = $top->subtreeIds();
                $inside = DriveFolder::query()->whereIn('id', $ids)->get()->keyBy('id');

                // Top down, so each is made again after the one it is in
                foreach ($ids as $id) {
                    $folder = $inside[$id];
                    $was['folders'][] = [
                        'id' => $folder->id,
                        'ref' => $folder->ref_id,
                        'name' => $folder->name,
                        'parent' => $folder->parent_id,
                        'by' => $folder->created_by,
                        'at' => $folder->created_at?->toIso8601String(),
                    ];
                }

                $this->owner->driveFiles()->whereIn('folder_id', $ids)->each(function (DriveFile $file) use (&$was) {
                    $was['files'][$file->id] = $file->folder_id;
                    $file->delete();
                });

                // Its folders go with it through the parent_id cascade
                $top->delete();
            }

            foreach ($this->files as $file) {
                // Gone already, with a folder chosen
                if (! array_key_exists($file->id, $was['files'])) {
                    $was['files'][$file->id] = $file->folder_id;
                    $file->delete();
                }
            }
        });

        return $this->answer(
            __('Moved :count to the trash.', ['count' => $this->counted()]),
            $this->count() ? $this->token('trash', $was) : null,
        );
    }

    // ------------------------------------------------------ In the trash

    /**
     * Back out of the trash, each to its folder, or the top when it has gone.
     *
     * @return array<string, mixed>
     */
    public function restore(): array
    {
        DB::transaction(fn () => $this->files->each(fn (DriveFile $file) => $file->restore()));

        return $this->answer(
            __('Put back :count.', ['count' => $this->counted()]),
            $this->count() ? $this->token('restore', ['files' => $this->files->pluck('id')->all()]) : null,
        );
    }

    /**
     * Gone for good, bytes and all: no undoing this.
     *
     * @return array<string, mixed>
     */
    public function forever(): array
    {
        // One by one, so each one's bytes go with it
        $this->files->each(fn (DriveFile $file) => $file->forceDelete());

        return $this->answer(__('Deleted :count for good.', ['count' => $this->counted()]), null);
    }

    // ---------------------------------------------------------- Undoing

    /**
     * What an action's `undo` token says, put back as it was where it still
     * can be: each one checked again.
     *
     * @return array<string, mixed>
     */
    public static function undo(Owner $owner, User $by, string $token): array
    {
        try {
            $said = json_decode(Crypt::decryptString($token), true, flags: JSON_THROW_ON_ERROR);
        } catch (DecryptException|\JsonException) {
            $said = null;
        }

        if (! is_array($said) || ($said['by'] ?? null) !== $by->id || ($said['owner'] ?? null) !== self::ownerKey($owner)) {
            throw ValidationException::withMessages(['undo' => __('That can’t be undone here.')]);
        }

        if (($said['until'] ?? 0) < now()->getTimestamp()) {
            throw ValidationException::withMessages(['undo' => __('That was too long ago to undo.')]);
        }

        $was = (array) ($said['was'] ?? []);
        $done = DB::transaction(fn () => match ($said['kind'] ?? null) {
            'move' => self::moveBack($owner, $by, $was),
            'trash' => self::outOfTrash($owner, $by, $was),
            'restore' => self::backInTrash($owner, $by, $was),
            default => 0,
        });

        return ['done' => $done, 'message' => __('Undone: :count put back as they were.', ['count' => self::many($done)])];
    }

    /** @param array<string, mixed> $was */
    private static function moveBack(Owner $owner, User $by, array $was): int
    {
        $done = 0;
        $folderIds = $owner->driveFolders()->pluck('id')->all();
        $there = fn (?int $id) => $id !== null && in_array($id, $folderIds, true) ? $id : null;

        foreach ($owner->driveFiles()->whereIn('id', array_keys($was['files'] ?? []))->get() as $file) {
            if (Gate::forUser($by)->allows('update', $file)) {
                $file->folder_id = $there($was['files'][$file->id]);
                $file->save();
                $done++;
            }
        }

        foreach ($owner->driveFolders()->whereIn('id', array_keys($was['folders'] ?? []))->get() as $folder) {
            $parent = $there($was['folders'][$folder->id]);

            if (Gate::forUser($by)->allows('update', $folder) && ($parent === null || ! in_array($parent, $folder->subtreeIds(), true))) {
                $folder->parent_id = $parent;
                $folder->save();
                $done++;
            }
        }

        return $done;
    }

    /** @param array<string, mixed> $was */
    private static function outOfTrash(Owner $owner, User $by, array $was): int
    {
        $mayMake = ! $owner instanceof Project || Gate::forUser($by)->allows('contribute', $owner);
        // Each folder's id then => its id now
        $now = [];

        foreach ($mayMake ? ($was['folders'] ?? []) : [] as $one) {
            $kept = $owner->driveFolders()->whereKey($one['id'])->first();

            if ($kept !== null) {
                $now[$one['id']] = $kept->id;

                continue;
            }

            $folder = new DriveFolder([
                'name' => $one['name'],
                'parent_id' => $now[$one['parent']] ?? ($one['parent'] !== null ? $owner->driveFolders()->whereKey($one['parent'])->value('id') : null),
            ]);
            // Its link as it was, when nothing has taken it since
            $folder->ref_id = DriveFolder::query()->where('ref_id', $one['ref'])->exists() ? null : $one['ref'];
            $folder->setAttribute($owner->ownerColumn(), $owner->getKey());
            $folder->created_by = $one['by'] ?? $by->id;

            if ($one['at'] ?? null) {
                $folder->created_at = $one['at'];
            }

            $folder->save();
            $now[$one['id']] = $folder->id;
        }

        $done = count(array_filter($was['folders'] ?? [], fn (array $one) => isset($now[$one['id']])));

        foreach ($owner->driveFiles()->onlyTrashed()->whereIn('id', array_keys($was['files'] ?? []))->get() as $file) {
            if (! Gate::forUser($by)->allows('delete', $file)) {
                continue;
            }

            $folderId = $was['files'][$file->id];
            $file->folder_id = $now[$folderId] ?? ($folderId !== null ? $owner->driveFolders()->whereKey($folderId)->value('id') : null);
            $file->restore();
            $done++;
        }

        return $done;
    }

    /** @param array<string, mixed> $was */
    private static function backInTrash(Owner $owner, User $by, array $was): int
    {
        $done = 0;

        foreach ($owner->driveFiles()->whereIn('id', $was['files'] ?? [])->get() as $file) {
            if (Gate::forUser($by)->allows('delete', $file)) {
                $file->delete();
                $done++;
            }
        }

        return $done;
    }

    // -------------------------------------------------------- Answering

    /**
     * How many were done, how many left out and why, in one sentence for the
     * person, and the token to undo it.
     *
     * @return array<string, mixed>
     */
    private function answer(string $said, ?string $undo): array
    {
        $out = array_sum($this->skipped);
        $whys = implode('; ', array_map(
            fn (string $why, int $count) => $out === $count ? self::WHY[$why] : "{$count} ".self::WHY[$why],
            array_keys($this->skipped),
            $this->skipped,
        ));

        return [
            'done' => $this->count(),
            'skipped' => $out,
            'why' => array_map(fn (string $why) => self::WHY[$why], array_keys($this->skipped)),
            'message' => $out === 0 ? $said : $said.' '.__(':count left out: :why.', ['count' => $out, 'why' => $whys]),
            'undo' => $undo,
        ];
    }

    /** "1 item", "12 items". */
    private function counted(): string
    {
        return self::many($this->count());
    }

    private static function many(int $count): string
    {
        return trans_choice(':count item|:count items', $count, ['count' => $count]);
    }

    /** @param array<string, mixed> $was */
    private function token(string $kind, array $was): string
    {
        return Crypt::encryptString((string) json_encode([
            'kind' => $kind,
            'by' => $this->by->id,
            'owner' => self::ownerKey($this->owner),
            'until' => now()->addMinutes(self::UNDO_MINUTES)->getTimestamp(),
            'was' => $was,
        ]));
    }

    private static function ownerKey(Owner $owner): string
    {
        return $owner->ownerColumn().':'.$owner->getKey();
    }

    // ------------------------------------------------------------ Zipped

    /**
     * Where each file chosen goes in a zip under `$top`: a file at the top, a
     * folder with what is in it, as it sits. A file inside a folder chosen is
     * there once, in its folder.
     *
     * @return list<array{0: DriveFile, 1: string}>
     */
    public function zipped(string $top, callable $fileName): array
    {
        $all = DriveFolder::query()->where($this->owner->ownerColumn(), $this->owner->getKey())->get(['id', 'parent_id', 'name'])->keyBy('id');
        $chosen = $this->folders->keyBy('id');
        $entries = [];
        $taken = [];

        // The path of a folder inside a chosen one, from the chosen one down;
        // null when it is in none
        $pathOf = function (?int $id) use ($all, $chosen, $top, $fileName): ?string {
            $names = [];
            $at = null;

            for ($folder = $all->get($id); $folder !== null; $folder = $all->get($folder->parent_id)) {
                array_unshift($names, $fileName($folder->name));

                if ($chosen->has($folder->id)) {
                    $at = count($names);
                }
            }

            // The highest chosen one is where its path starts
            return $at === null ? null : implode('/', [$top, ...array_slice($names, count($names) - $at)]);
        };

        if ($chosen->isNotEmpty()) {
            $ids = $chosen->flatMap(fn (DriveFolder $folder) => $folder->subtreeIds())->unique()->all();

            foreach ($this->owner->driveFiles()->whereIn('folder_id', $ids)->orderBy('name')->get() as $file) {
                $path = $pathOf($file->folder_id);

                if ($path !== null && Gate::forUser($this->by)->allows('view', $file)) {
                    $entries[] = [$file, $path];
                    $taken[$file->id] = true;
                }
            }
        }

        foreach ($this->files->sortBy('name') as $file) {
            if (! isset($taken[$file->id])) {
                $entries[] = [$file, $top];
            }
        }

        return $entries;
    }

    /**
     * The files and folders a zip is to hold, kept to be fetched by a link of
     * its own: there may be too many to name in one.
     *
     * @return array{files: list<int>, folders: list<int>}
     */
    public function kept(): array
    {
        return [
            'files' => array_values(array_map(intval(...), $this->files->pluck('id')->all())),
            'folders' => array_values(array_map(intval(...), $this->folders->pluck('id')->all())),
        ];
    }

    /**
     * The selection kept() gave, as its ids, found again in the owner's Drive.
     *
     * @param  array{files?: list<int>, folders?: list<int>}  $kept
     */
    public static function found(Owner $owner, User $by, array $kept): self
    {
        $files = $owner->driveFiles()->whereIn('id', $kept['files'] ?? [])->get()
            ->filter(fn (DriveFile $file) => Gate::forUser($by)->allows('view', $file))->values();
        $folders = $owner->driveFolders()->whereIn('id', $kept['folders'] ?? [])->get()
            ->filter(fn (DriveFolder $folder) => Gate::forUser($by)->allows('view', $folder))->values();

        return new self($owner, $by, $files, $folders);
    }

    /** "<owner key>" as the token and a kept zip are tied to. */
    public static function ownerOf(Owner $owner): string
    {
        return self::ownerKey($owner);
    }
}
