<?php

namespace App\Models\Board;

use App\Events\Deleted;
use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\HasSnippet;
use App\Models\Concerns\RecordsEditor;
use App\Models\Concerns\TellsLists;
use App\Models\Prototype\PrototypeComment;
use App\Models\Prototype\PrototypePlay;
use App\Support\Board\BoardVersions;
use App\Support\Live\Collab;
use App\Support\Live\Live;
use Database\Factories\Board\BoardFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * An endless canvas of shapes, notes and connectors, filed in folders like a note.
 *
 * @property int $id
 * @property string $ref_id
 * @property int|null $folder_id
 * @property string $title
 * @property string $kind a board, a prototype (screens at a device's size), a CAD board (parts drawn to cut), or a circuit (a breadboard wired and run)
 * @property array{device: string, start: string|null, data?: string}|null $prototype a prototype's own settings: its device, the screen Play opens on, and where Play's saves go
 * @property array{width: float|int, height: float|int, thickness: float|int, material: string, kerf: float|int}|null $cad a CAD board's sheet: its size and thickness in mm, what it is, and the beam's kerf
 * @property array<string, mixed>|null $plan a floor plan's settings: its storeys, new walls' thickness, the roof, north and where it stands (features/floorplans/model.ts)
 * @property array<string, mixed>|null $content
 * @property string|null $plain_text
 * @property string|null $ydoc the collaboration server's shared state, base64
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['title', 'content'])]
#[Hidden(['ydoc'])]
class Board extends Model
{
    public const BOARD = 'board';

    /** Clickable screens to show someone before anything is built: frames at a device's size. */
    public const PROTOTYPE = 'prototype';

    /** Parts drawn to the millimetre for a laser to cut (#97): a sheet, and what is cut from it. */
    public const CAD = 'cad';

    /** A breadboard wired and run (#105): its parts drawn as they look, an Arduino and its sketch. */
    public const CIRCUIT = 'circuit';

    /** Slides to show: a board with the tools for slides and not the rest. */
    public const PRESENTATION = 'presentation';

    /** A house drawn to scale (#140): walls, doors, windows and rooms, storey by storey, and its 3D. */
    public const FLOOR_PLAN = 'floor_plan';

    /** A CAD board's sheet, as a new one starts. */
    public const CAD_DEFAULTS = ['width' => 300, 'height' => 200, 'thickness' => 3, 'material' => 'plywood', 'kerf' => 0.15];

    /** What a prototype may be made for. */
    public const DEVICES = ['phone', 'tablet', 'desktop'];

    /**
     * What Play's saves and deletes change: each play's own copy of the
     * tables (the default), or the project's tables themselves.
     */
    public const PROTOTYPE_DATA = ['play', 'tables'];

    /** What its lists show of it: other saves, made while it is edited, aren't told. */
    public const LISTED_BY = ['title', 'folder_id'];

    /** What the people editing a board share live, besides where it is filed. */
    private const SHARED = ['content', 'title'];

    /** Being put back as a version had it: kept already, so no safety net (#66). */
    public bool $restoring = false;

    /** @use HasFactory<BoardFactory> */
    use BelongsToOwner, HasFactory, HasRefId, HasSnippet, RecordsEditor, TellsLists;

    /**
     * Mirror the column defaults so new instances match what the database stores.
     *
     * @var array<string, mixed>
     */
    protected $attributes = [
        'title' => '',
        'kind' => self::BOARD,
    ];

    /**
     * Keep the searchable text in step with what is written on the board.
     */
    protected static function booted(): void
    {
        static::saving(function (Board $board) {
            if ($board->isDirty('content')) {
                $board->plain_text = $board->writtenText() ?: null;
            }

            // A save that takes a lot away keeps the board as it was first (#66)
            BoardVersions::keepIfMuchGoes($board);
        });

        // History, however it was saved: on its page, together through the
        // collaboration server, over MCP or by a workflow
        static::saved(function (Board $board) {
            if ($board->wasChanged('content')) {
                $board->snapshotIfDue();
            }
        });

        // Changed from elsewhere -- MCP, a rename from the list -- rather than
        // by the collaboration server: taken into its shared state there, so
        // whoever has it open sees it, and a copy held offline merges with it
        // rather than undoing it (Collab::replace)
        static::saved(function (Board $board) {
            if ($board->wasChanged(self::SHARED) && ! $board->wasChanged('ydoc')) {
                Collab::replaceOrDrop($board);
            }
        });

        static::deleted(fn (Board $board) => Live::tell(new Deleted($board)));
    }

    /**
     * Every label on the board, as one searchable string.
     */
    public function writtenText(): string
    {
        $items = $this->content['items'] ?? [];

        if (! is_array($items)) {
            return '';
        }

        $labels = array_filter(
            array_map(
                // (with the names of a table's columns or a class's members)
                fn ($item) => is_array($item) ? trim(implode(' ', [
                    trim((string) ($item['text'] ?? '')),
                    ...array_column(is_array($item['rows'] ?? null) ? $item['rows'] : [], 'name'),
                ])) : '',
                $items,
            ),
            fn (string $label) => $label !== '',
        );

        return implode(' · ', $labels);
    }

    /**
     * How many things are on the board, for the list.
     */
    public function itemCount(): int
    {
        $items = $this->content['items'] ?? [];

        return is_array($items) ? count($items) : 0;
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'content' => 'array',
            'prototype' => 'array',
            'cad' => 'array',
            'plan' => 'array',
        ];
    }

    public function isPrototype(): bool
    {
        return $this->kind === self::PROTOTYPE;
    }

    public function isCad(): bool
    {
        return $this->kind === self::CAD;
    }

    public function isCircuit(): bool
    {
        return $this->kind === self::CIRCUIT;
    }

    public function isPresentation(): bool
    {
        return $this->kind === self::PRESENTATION;
    }

    public function isFloorPlan(): bool
    {
        return $this->kind === self::FLOOR_PLAN;
    }

    /**
     * A prototype's comments, pinned to its screens.
     *
     * @return HasMany<PrototypeComment, $this>
     */
    public function prototypeComments(): HasMany
    {
        return $this->hasMany(PrototypeComment::class);
    }

    /**
     * Each time a prototype was played.
     *
     * @return HasMany<PrototypePlay, $this>
     */
    public function prototypePlays(): HasMany
    {
        return $this->hasMany(PrototypePlay::class);
    }

    /**
     * Its versions, newest first.
     *
     * @return HasMany<BoardVersion, $this>
     */
    public function versions(): HasMany
    {
        return $this->hasMany(BoardVersion::class)->latest('id');
    }

    /**
     * Keep a version of the board: as it is now, or as it was (`$content`
     * and `$title`) -- with why, when a save took a lot away. Unpinned
     * versions beyond the newest BoardVersion::KEEP_UNPINNED are pruned;
     * pinned ones never are.
     *
     * @param  array<string, mixed>|null  $content
     */
    public function keep(?array $content, string $title, ?string $reason = null, bool $pinned = false, ?string $label = null): BoardVersion
    {
        $version = $this->versions()->make([
            'title' => $title,
            'content' => $content,
            'reason' => $reason,
            'pinned_at' => $pinned ? now() : null,
            'label' => $pinned ? $label : null,
        ]);
        $version->save();

        $stale = $this->versions()->whereNull('pinned_at')->skip(BoardVersion::KEEP_UNPINNED)->take(PHP_INT_MAX)->pluck('id');
        BoardVersion::whereIn('id', $stale)->delete();

        return $version;
    }

    /** A version of the board as it is now. */
    public function snapshot(bool $pinned = false, ?string $label = null): BoardVersion
    {
        return $this->keep($this->content, $this->title, pinned: $pinned, label: $label);
    }

    /**
     * A version unless one was taken a moment ago, so a board being edited
     * keeps one per stretch of editing rather than one per drag.
     */
    public function snapshotIfDue(): void
    {
        $last = $this->versions()->first();

        if (! $last || $last->created_at->lte(now()->subMinutes(BoardVersion::INTERVAL_MINUTES))) {
            $this->snapshot();
        }
    }

    /**
     * The board put back as it was in a version. What it is now is kept
     * first, so a restore can itself be undone; whoever has it open is
     * given it (Collab::replace, as for any save not theirs).
     */
    public function restoreTo(BoardVersion $version): void
    {
        $this->snapshot();
        $this->restoring = true;

        try {
            $this->fill(['title' => $version->title, 'content' => $version->content])->save();
        } finally {
            $this->restoring = false;
        }
    }

    /**
     * Get the folder the board is filed in, if any.
     *
     * @return BelongsTo<BoardFolder, $this>
     */
    public function folder(): BelongsTo
    {
        return $this->belongsTo(BoardFolder::class, 'folder_id');
    }
}
