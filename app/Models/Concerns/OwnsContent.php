<?php

namespace App\Models\Concerns;

use App\Models\Board\Board;
use App\Models\Board\BoardFolder;
use App\Models\Board\BoardShape;
use App\Models\Browser\BrowserSuite;
use App\Models\Connection;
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
use App\Models\Owner;
use App\Models\Table\Table;
use App\Models\Table\TableFolder;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowFolder;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * An Owner's notes, boards, tables, trips, saved places, Drive, connections and workflows, reached through its own column
 * -- "user_id" for a User, "project_id" for a Project -- so each only ever
 * sees its own.
 *
 * @phpstan-require-implements Owner
 */
trait OwnsContent
{
    public function ownerColumn(): string
    {
        return $this->getForeignKey();
    }

    /**
     * @return HasMany<Note, $this>
     */
    public function notes(): HasMany
    {
        // A synced block is kept as a note, but is not one of its notes
        return $this->hasMany(Note::class)->where('synced', false);
    }

    /**
     * Its synced blocks: words shown in several notes, kept as notes
     * (App\Support\Note\SyncedBlocks).
     *
     * @return HasMany<Note, $this>
     */
    public function syncedBlocks(): HasMany
    {
        return $this->hasMany(Note::class)->where('synced', true);
    }

    /**
     * Its notes and its synced blocks together: what can be read or changed
     * by ref_id.
     *
     * @return HasMany<Note, $this>
     */
    public function notesAndSyncedBlocks(): HasMany
    {
        return $this->hasMany(Note::class);
    }

    /**
     * @return HasMany<NoteFolder, $this>
     */
    public function noteFolders(): HasMany
    {
        return $this->hasMany(NoteFolder::class);
    }

    /**
     * @return HasMany<Board, $this>
     */
    public function boards(): HasMany
    {
        // A prototype is kept as a board, but is not one of its boards
        return $this->hasMany(Board::class)->where('kind', Board::BOARD);
    }

    /**
     * Its boards and its prototypes together: what an MCP client reaches with
     * the board tools, a prototype's screens being frames on a board.
     *
     * @return HasMany<Board, $this>
     */
    public function boardsAndPrototypes(): HasMany
    {
        return $this->hasMany(Board::class);
    }

    /**
     * Its prototypes: clickable screens, kept as boards.
     *
     * @return HasMany<Board, $this>
     */
    public function prototypes(): HasMany
    {
        return $this->hasMany(Board::class)->where('kind', Board::PROTOTYPE);
    }

    /**
     * Its CAD boards: parts drawn to the millimetre to cut, kept as boards.
     *
     * @return HasMany<Board, $this>
     */
    public function cads(): HasMany
    {
        return $this->hasMany(Board::class)->where('kind', Board::CAD);
    }

    /**
     * Its circuits: breadboards wired and run, kept as boards.
     *
     * @return HasMany<Board, $this>
     */
    public function circuits(): HasMany
    {
        return $this->hasMany(Board::class)->where('kind', Board::CIRCUIT);
    }

    /**
     * Its presentations: slides to show, kept as boards.
     *
     * @return HasMany<Board, $this>
     */
    public function presentations(): HasMany
    {
        return $this->hasMany(Board::class)->where('kind', Board::PRESENTATION);
    }

    /**
     * Its floor plans: houses drawn to scale, kept as boards, each with its 3D.
     *
     * @return HasMany<Board, $this>
     */
    public function floorPlans(): HasMany
    {
        return $this->hasMany(Board::class)->where('kind', Board::FLOOR_PLAN);
    }

    /**
     * @return HasMany<BoardFolder, $this>
     */
    public function boardFolders(): HasMany
    {
        return $this->hasMany(BoardFolder::class);
    }

    /**
     * Shapes of its own, made on a board, for any of its boards.
     *
     * @return HasMany<BoardShape, $this>
     */
    public function boardShapes(): HasMany
    {
        return $this->hasMany(BoardShape::class);
    }

    /**
     * @return HasMany<Table, $this>
     */
    public function tables(): HasMany
    {
        return $this->hasMany(Table::class);
    }

    /**
     * @return HasMany<TableFolder, $this>
     */
    public function tableFolders(): HasMany
    {
        return $this->hasMany(TableFolder::class);
    }

    /**
     * @return HasMany<Trip, $this>
     */
    public function trips(): HasMany
    {
        return $this->hasMany(Trip::class);
    }

    /**
     * @return HasMany<TripFolder, $this>
     */
    public function tripFolders(): HasMany
    {
        return $this->hasMany(TripFolder::class);
    }

    /**
     * @return HasMany<Design, $this>
     */
    public function designs(): HasMany
    {
        return $this->hasMany(Design::class);
    }

    /**
     * @return HasMany<DesignFolder, $this>
     */
    public function designFolders(): HasMany
    {
        return $this->hasMany(DesignFolder::class);
    }

    /**
     * @return HasMany<Graphic, $this>
     */
    public function graphics(): HasMany
    {
        return $this->hasMany(Graphic::class);
    }

    /**
     * @return HasOne<BrandKit, $this>
     */
    public function brandKit(): HasOne
    {
        return $this->hasOne(BrandKit::class);
    }

    /**
     * @return HasMany<Song, $this>
     */
    public function songs(): HasMany
    {
        return $this->hasMany(Song::class);
    }

    /**
     * @return HasMany<SongFolder, $this>
     */
    public function songFolders(): HasMany
    {
        return $this->hasMany(SongFolder::class);
    }

    /**
     * @return HasMany<Exercise, $this>
     */
    public function exercises(): HasMany
    {
        return $this->hasMany(Exercise::class);
    }

    /**
     * @return HasMany<ExerciseFolder, $this>
     */
    public function exerciseFolders(): HasMany
    {
        return $this->hasMany(ExerciseFolder::class);
    }

    /**
     * @return HasMany<PlaceList, $this>
     */
    public function placeLists(): HasMany
    {
        return $this->hasMany(PlaceList::class);
    }

    /**
     * @return HasMany<Place, $this>
     */
    public function places(): HasMany
    {
        return $this->hasMany(Place::class);
    }

    /**
     * @return HasMany<DriveFile, $this>
     */
    public function driveFiles(): HasMany
    {
        return $this->hasMany(DriveFile::class);
    }

    /**
     * @return HasMany<DriveFolder, $this>
     */
    public function driveFolders(): HasMany
    {
        return $this->hasMany(DriveFolder::class);
    }

    /**
     * @return HasMany<Connection, $this>
     */
    public function connections(): HasMany
    {
        return $this->hasMany(Connection::class);
    }

    /**
     * @return HasMany<Workflow, $this>
     */
    public function workflows(): HasMany
    {
        return $this->hasMany(Workflow::class);
    }

    /**
     * @return HasMany<WorkflowFolder, $this>
     */
    public function workflowFolders(): HasMany
    {
        return $this->hasMany(WorkflowFolder::class);
    }

    /**
     * @return HasMany<BrowserSuite, $this>
     */
    public function browserSuites(): HasMany
    {
        return $this->hasMany(BrowserSuite::class);
    }
}
