<?php

namespace App\Support\Note;

use App\Models\Note\Note;
use App\Models\Owner;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;

/**
 * A folder's notes in an order someone set, to read one after another
 * (#117). The order is kept once, on the notes (position, 1 first), not as
 * links from page to page: previous and next follow from it. Notes never
 * put in order come after those that are, the last edited first, as a
 * folder lists them.
 *
 * A folder is ordered while any note in it has a place. The top level of an
 * owner's notes is a folder like any other here.
 */
final class NoteOrder
{
    /**
     * The owner's notes in one folder (null: the top level).
     *
     * @return HasMany<Note, covariant Model&Owner>
     */
    public static function in(Owner $owner, ?int $folder): HasMany
    {
        return $owner->notes()->where('folder_id', $folder);
    }

    /**
     * A query of notes put as the order says.
     *
     * @template TModel of Model
     *
     * @param  Builder<TModel>|HasMany<TModel, covariant Model>  $query
     * @return Builder<TModel>|HasMany<TModel, covariant Model>
     */
    public static function sorted(Builder|HasMany $query): Builder|HasMany
    {
        self::sort($query);

        return $query;
    }

    /**
     * Puts a query of notes, of any kind, in the order: by place, the rest
     * after, the last edited first.
     *
     * @param  Builder<covariant Model>|HasMany<covariant Model, covariant Model>  $query
     */
    public static function sort(Builder|HasMany $query): void
    {
        $query->orderByRaw('position is null')->orderBy('position')->orderByDesc('updated_at')->orderByDesc('id');
    }

    public static function isOrdered(Owner $owner, ?int $folder): bool
    {
        return self::in($owner, $folder)->whereNotNull('position')->exists();
    }

    /**
     * Puts a folder's notes in this order, by their ids: the rest have no
     * place, and come after. An empty list takes the order away. Nothing
     * else about the notes changes -- not when they were last edited.
     *
     * @param  list<int>  $ids
     */
    public static function set(Owner $owner, ?int $folder, array $ids): void
    {
        DB::transaction(function () use ($owner, $folder, $ids) {
            self::in($owner, $folder)->toBase()->update(['position' => null]);

            foreach (array_values(array_unique($ids)) as $at => $id) {
                self::in($owner, $folder)->whereKey($id)->toBase()->update(['position' => $at + 1]);
            }
        });
    }

    /**
     * Where a note goes when it is made in a folder, or moved into one: last,
     * when the folder is ordered; nowhere in particular when it is not.
     */
    public static function placeFor(Note $note): ?int
    {
        $owner = $note->owner();

        if (! self::isOrdered($owner, $note->folder_id)) {
            return null;
        }

        return (int) self::in($owner, $note->folder_id)->whereKeyNot($note->getKey() ?? 0)->max('position') + 1;
    }

    /**
     * Where a note sits in its ordered folder: its place, how many there
     * are, and the notes before and after it. Null when the folder is not
     * ordered.
     *
     * @return array{position: int, total: int, folder: array{ref_id: string, name: string}|null, previous: array{ref_id: string, title: string}|null, next: array{ref_id: string, title: string}|null}|null
     */
    public static function around(Note $note): ?array
    {
        $owner = $note->owner();

        if (! self::isOrdered($owner, $note->folder_id)) {
            return null;
        }

        $notes = self::sorted(self::in($owner, $note->folder_id))->get(['id', 'ref_id', 'title'])->values();
        $at = $notes->search(fn (Note $one) => $one->id === $note->id);

        if ($at === false) {
            return null;
        }

        $shown = fn (?Note $one) => $one ? ['ref_id' => $one->ref_id, 'title' => $one->title ?: 'Untitled'] : null;

        return [
            'position' => $at + 1,
            'total' => $notes->count(),
            'folder' => $note->folder ? ['ref_id' => $note->folder->ref_id, 'name' => $note->folder->name] : null,
            'previous' => $shown($notes->get($at - 1)),
            'next' => $shown($notes->get($at + 1)),
        ];
    }
}
