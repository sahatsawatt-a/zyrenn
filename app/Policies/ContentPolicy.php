<?php

namespace App\Policies;

use App\Models\Board\Board;
use App\Models\Board\BoardShape;
use App\Models\Browser\BrowserSuite;
use App\Models\Connection;
use App\Models\Design\Design;
use App\Models\Drive\DriveFile;
use App\Models\Exercise\Exercise;
use App\Models\Folder;
use App\Models\Graphic\Graphic;
use App\Models\Map\Place;
use App\Models\Map\PlaceList;
use App\Models\Map\Trip;
use App\Models\Music\Song;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\Table\Table;
use App\Models\User;
use App\Models\Workflow\Workflow;

/**
 * Notes, boards, tables, trips, designs, songs, graphics, exercises, saved places, Drive files, connections, workflows and every kind of folder. A user's own
 * are theirs alone; a project's can be seen by its members and changed by
 * its owners and editors.
 */
class ContentPolicy
{
    /** What it is the policy for, each a type its methods take. */
    public const MODELS = [Note::class, Board::class, BoardShape::class, Table::class, Trip::class, Design::class, Song::class, Graphic::class, Exercise::class, PlaceList::class, Place::class, DriveFile::class, Folder::class, Connection::class, Workflow::class, BrowserSuite::class];

    /**
     * Determine whether the user can view the thing.
     */
    public function view(User $user, Note|Board|BoardShape|Table|Trip|Design|Song|Graphic|Exercise|PlaceList|Place|DriveFile|Folder|Connection|Workflow|BrowserSuite $thing): bool
    {
        return $this->role($user, $thing) !== null;
    }

    /**
     * Determine whether the user can update the thing.
     */
    public function update(User $user, Note|Board|BoardShape|Table|Trip|Design|Song|Graphic|Exercise|PlaceList|Place|DriveFile|Folder|Connection|Workflow|BrowserSuite $thing): bool
    {
        return $this->canChange($user, $thing);
    }

    /**
     * Determine whether the user can delete the thing.
     */
    public function delete(User $user, Note|Board|BoardShape|Table|Trip|Design|Song|Graphic|Exercise|PlaceList|Place|DriveFile|Folder|Connection|Workflow|BrowserSuite $thing): bool
    {
        return $this->canChange($user, $thing);
    }

    private function canChange(User $user, Note|Board|BoardShape|Table|Trip|Design|Song|Graphic|Exercise|PlaceList|Place|DriveFile|Folder|Connection|Workflow|BrowserSuite $thing): bool
    {
        return in_array($this->role($user, $thing), [Project::OWNER, Project::EDITOR], true);
    }

    /**
     * The user's role over the thing, or null when they have none. Someone's
     * own things are theirs to do anything with, as a project's owner can.
     */
    private function role(User $user, Note|Board|BoardShape|Table|Trip|Design|Song|Graphic|Exercise|PlaceList|Place|DriveFile|Folder|Connection|Workflow|BrowserSuite $thing): ?string
    {
        if ($thing->user_id !== null) {
            return $thing->user_id === $user->id ? Project::OWNER : null;
        }

        return $thing->project?->roleOf($user);
    }
}
