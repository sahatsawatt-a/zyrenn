<?php

use App\Models\Board\Board;
use App\Models\Browser\BrowserSuite;
use App\Models\Chat\ChatRoom;
use App\Models\Design\Design;
use App\Models\Drive\DriveFile;
use App\Models\Exercise\Exercise;
use App\Models\Graphic\Graphic;
use App\Models\Map\Trip;
use App\Models\Music\Song;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\Table\Table;
use App\Models\User;
use App\Models\Workflow\Workflow;
use Illuminate\Support\Facades\Broadcast;

Broadcast::channel('App.Models.User.{id}', function ($user, $id) {
    return (int) $user->id === (int) $id;
});

// What a project's lists hold changing (ListChanged): any of its members
Broadcast::channel('projects.{project}', fn (User $user, Project $project) => $project->roleOf($user) !== null);

// Who has a note, board, table, trip, design or workflow open, and what changes in it. Anyone who
// may see it may listen; what they are shown of each other is their name.
$here = fn (User $user) => ['id' => $user->id, 'name' => $user->name];

Broadcast::channel('notes.{note}', fn (User $user, Note $note) => $user->can('view', $note) ? $here($user) : false);
Broadcast::channel('boards.{board}', fn (User $user, Board $board) => $user->can('view', $board) ? $here($user) : false);
Broadcast::channel('tables.{table}', fn (User $user, Table $table) => $user->can('view', $table) ? $here($user) : false);
// A spreadsheet open in the Spreadsheets app (a Drive file): who is there, where they are, what changes
Broadcast::channel('sheets.{file}', fn (User $user, DriveFile $file) => $user->can('view', $file) ? $here($user) : false);
Broadcast::channel('trips.{trip}', fn (User $user, Trip $trip) => $user->can('view', $trip) ? $here($user) : false);
Broadcast::channel('designs.{design}', fn (User $user, Design $design) => $user->can('view', $design) ? $here($user) : false);
Broadcast::channel('songs.{song}', fn (User $user, Song $song) => $user->can('view', $song) ? $here($user) : false);
Broadcast::channel('graphics.{graphic}', fn (User $user, Graphic $graphic) => $user->can('view', $graphic) ? $here($user) : false);
Broadcast::channel('exercises.{exercise}', fn (User $user, Exercise $exercise) => $user->can('view', $exercise) ? $here($user) : false);
Broadcast::channel('workflows.{workflow}', fn (User $user, Workflow $workflow) => $user->can('view', $workflow) ? $here($user) : false);
// A suite of browser checks open: how each of its runs goes, as it goes
Broadcast::channel('checks.{suite}', fn (User $user, BrowserSuite $suite) => $user->can('view', $suite) ? $here($user) : false);

// Who has a chat room open, and what is said in it: anyone in the room
Broadcast::channel('chats.{room}', fn (User $user, ChatRoom $room) => $room->includes($user) ? $here($user) : false);
