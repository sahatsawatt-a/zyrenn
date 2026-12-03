<?php

namespace App\Models;

use App\Models\Board\Board;
use App\Models\Board\BoardFolder;
use App\Models\Browser\BrowserSuite;
use App\Models\Design\Design;
use App\Models\Design\DesignFolder;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseFolder;
use App\Models\Graphic\BrandKit;
use App\Models\Graphic\Graphic;
use App\Models\Map\Place;
use App\Models\Map\PlaceList;
use App\Models\Map\Trip;
use App\Models\Map\TripFolder;
use App\Models\Music\Song;
use App\Models\Music\SongFolder;
use App\Models\Note\Note;
use App\Models\Note\NoteFolder;
use App\Models\Table\Table;
use App\Models\Table\TableFolder;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowFolder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * Whoever notes, boards, tables, trips, saved places, Drive files, connections and workflows belong to: a user, for their
 * own, or a project, for what its members share. Things go with their owner.
 *
 * @see Concerns\OwnsContent
 */
interface Owner
{
    /**
     * The column a thing names its owner in: "user_id" or "project_id".
     */
    public function ownerColumn(): string;

    /**
     * Where the owner's Drive keeps its bytes, on DriveFile::DISK.
     */
    public function driveDirectory(): string;

    /**
     * @return mixed
     */
    public function getKey();

    /**
     * @return HasMany<Note, covariant Model&Owner>
     */
    public function notes(): HasMany;

    /**
     * @return HasMany<Note, covariant Model&Owner>
     */
    public function syncedBlocks(): HasMany;

    /**
     * @return HasMany<Note, covariant Model&Owner>
     */
    public function notesAndSyncedBlocks(): HasMany;

    /**
     * @return HasMany<NoteFolder, covariant Model&Owner>
     */
    public function noteFolders(): HasMany;

    /**
     * @return HasMany<Board, covariant Model&Owner>
     */
    public function boards(): HasMany;

    /**
     * Its CAD boards: parts drawn to cut, kept as boards.
     *
     * @return HasMany<Board, covariant Model&Owner>
     */
    public function cads(): HasMany;

    /**
     * Its circuits: breadboards wired and run, kept as boards.
     *
     * @return HasMany<Board, covariant Model&Owner>
     */
    public function circuits(): HasMany;

    /**
     * Its presentations: slides to show, kept as boards.
     *
     * @return HasMany<Board, covariant Model&Owner>
     */
    public function presentations(): HasMany;

    /**
     * Its floor plans: houses drawn to scale, kept as boards.
     *
     * @return HasMany<Board, covariant Model&Owner>
     */
    public function floorPlans(): HasMany;

    /**
     * Boards and prototypes together, as the MCP board tools reach them.
     *
     * @return HasMany<Board, covariant Model&Owner>
     */
    public function boardsAndPrototypes(): HasMany;

    /**
     * @return HasMany<BoardFolder, covariant Model&Owner>
     */
    public function boardFolders(): HasMany;

    /**
     * @return HasMany<Table, covariant Model&Owner>
     */
    public function tables(): HasMany;

    /**
     * @return HasMany<TableFolder, covariant Model&Owner>
     */
    public function tableFolders(): HasMany;

    /**
     * @return HasMany<Trip, covariant Model&Owner>
     */
    public function trips(): HasMany;

    /**
     * @return HasMany<TripFolder, covariant Model&Owner>
     */
    public function tripFolders(): HasMany;

    /**
     * @return HasMany<Design, covariant Model&Owner>
     */
    public function designs(): HasMany;

    /**
     * @return HasMany<DesignFolder, covariant Model&Owner>
     */
    public function designFolders(): HasMany;

    /**
     * @return HasMany<Graphic, covariant Model&Owner>
     */
    public function graphics(): HasMany;

    /**
     * @return HasOne<BrandKit, covariant Model&Owner>
     */
    public function brandKit(): HasOne;

    /**
     * @return HasMany<Song, covariant Model&Owner>
     */
    public function songs(): HasMany;

    /**
     * @return HasMany<SongFolder, covariant Model&Owner>
     */
    public function songFolders(): HasMany;

    /**
     * @return HasMany<Exercise, covariant Model&Owner>
     */
    public function exercises(): HasMany;

    /**
     * @return HasMany<ExerciseFolder, covariant Model&Owner>
     */
    public function exerciseFolders(): HasMany;

    /**
     * @return HasMany<PlaceList, covariant Model&Owner>
     */
    public function placeLists(): HasMany;

    /**
     * @return HasMany<Place, covariant Model&Owner>
     */
    public function places(): HasMany;

    /**
     * @return HasMany<DriveFile, covariant Model&Owner>
     */
    public function driveFiles(): HasMany;

    /**
     * @return HasMany<DriveFolder, covariant Model&Owner>
     */
    public function driveFolders(): HasMany;

    /**
     * @return HasMany<Connection, covariant Model&Owner>
     */
    public function connections(): HasMany;

    /**
     * @return HasMany<Workflow, covariant Model&Owner>
     */
    public function workflows(): HasMany;

    /**
     * @return HasMany<WorkflowFolder, covariant Model&Owner>
     */
    public function workflowFolders(): HasMany;

    /**
     * @return HasMany<BrowserSuite, covariant Model&Owner>
     */
    public function browserSuites(): HasMany;
}
