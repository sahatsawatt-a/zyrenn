<?php

namespace App\Mcp\Tools\Notes;

use App\Mcp\Tools\Concerns\ListsThings;
use App\Mcp\Tools\NoteTool;
use App\Support\Note\NoteOrder;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List notes, most recently edited first; a folder kept in order (set-note-order) lists in that order, each with its "position". Optionally narrow to one folder, or search titles and note text.')]
class ListNotes extends NoteTool
{
    use ListsThings;

    /**
     * @param  Builder<covariant Model>|HasMany<covariant Model, covariant Model>  $query
     */
    protected function listOrder(Builder|HasMany $query, bool $inFolder): void
    {
        if ($inFolder) {
            NoteOrder::sort($query);
        } else {
            $query->latest('updated_at');
        }
    }
}
