<?php

namespace App\Models\Note;

use App\Events\Deleted;
use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\HasSnippet;
use App\Models\Concerns\RecordsEditor;
use App\Models\Concerns\SharedByLink;
use App\Models\Concerns\TellsLists;
use App\Models\User;
use App\Support\Live\Collab;
use App\Support\Live\Live;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\NoteBlocks;
use App\Support\Note\NoteOrder;
use App\Support\Note\PageLinks;
use App\Support\Note\SyncedBlocks;
use App\Support\PublicLink;
use Carbon\CarbonInterface;
use Database\Factories\Note\NoteFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Context;

/**
 * @property int $id
 * @property string $ref_id
 * @property int|null $folder_id
 * @property string $title
 * @property array<string, mixed>|null $content
 * @property string|null $plain_text
 * @property string|null $ydoc the collaboration server's shared state, base64
 * @property bool $is_wide
 * @property bool $synced words shown in several notes at once, rather than a note (SyncedBlocks)
 * @property int|null $position its place in its folder, when the folder is kept in order (NoteOrder)
 * @property string|null $saved_via how what it says was last saved (NoteVersion::VIAS)
 * @property string|null $share_token the secret in its public link, while anyone with it may read it
 * @property Carbon|null $shared_at
 * @property array{header: string, footer: string, numbers: bool}|null $pdf_margins its PDF's own header and footer, and page numbers; null as usual (NotePdfMarginsController)
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['title', 'content', 'is_wide'])]
#[Hidden(['ydoc'])]
class Note extends Model
{
    /** What its lists show of it: other saves, made while it is edited, aren't told. */
    public const LISTED_BY = ['title', 'folder_id'];

    /** What the people editing a note share live, besides where it is filed. */
    private const SHARED = ['content', 'title', 'is_wide'];

    /** @use HasFactory<NoteFactory> */
    use BelongsToOwner, HasFactory, HasRefId, HasSnippet, RecordsEditor, SharedByLink, TellsLists;

    /**
     * Mirror the column defaults so new instances match what the database stores.
     *
     * @var array<string, mixed>
     */
    protected $attributes = [
        'title' => '',
        'is_wide' => false,
        'synced' => false,
    ];

    /**
     * Keep the searchable text copy of the body in step with the content.
     */
    protected static function booted(): void
    {
        static::saving(function (Note $note) {
            // Written here, not by an editor through the collaboration
            // server: nothing the app being served would drop (#65)
            if ($note->isDirty('content') && ! $note->isDirty('ydoc') && is_array($note->content)) {
                NoteBlocks::refuseUnserved($note->content);
            }

            // A synced block written as Markdown, ":::synced", is made one --
            // or is one already, and only referred to
            if ($note->isDirty('content') && ! $note->isDirty('ydoc') && is_array($note->content)) {
                $note->content = SyncedBlocks::settled($note->content, $note->owner(), $note->created_by ?? $note->user_id, SyncedBlocks::refs(self::keptContent($note)));
            }

            // Every block can be named on its own (NoteBlocks). What the
            // collaboration server keeps has its ids already, given where the
            // blocks were written, so the live copy and this one agree
            if ($note->isDirty('content') && ! $note->isDirty('ydoc')) {
                $note->content = NoteBlocks::withIds($note->content);
            }

            // A link that only names a page -- [[Budget]], as Markdown has it --
            // is pointed at that page, found among the owner's
            if ($note->isDirty('content') && ! $note->isDirty('ydoc') && $note->content !== null) {
                [$note->content] = PageLinks::resolve($note->content, $note->owner());
            }

            if ($note->isDirty('content')) {
                $note->plain_text = $note->writtenOut();
            }

            // Made in, or moved into, a folder kept in order: last in it (#117);
            // out of the order of the folder it left
            if (! $note->synced && (! $note->exists || $note->isDirty('folder_id'))) {
                $note->position = NoteOrder::placeFor($note);
            }

            // How what it says was saved, for the version kept of it (NoteVersion::VIAS)
            if ($note->isDirty(['title', 'content'])) {
                $note->saved_via = Context::getHidden(NoteVersion::VIA_CONTEXT) ?? 'app';
            }
        });

        static::saved(function (Note $note) {
            // Changed from elsewhere -- MCP, a rename from the list -- rather
            // than by the collaboration server: taken into its shared state
            // there, so whoever has it open sees it, and a copy held offline
            // merges with it rather than undoing it (Collab::replace)
            if ($note->wasChanged(self::SHARED) && ! $note->wasChanged('ydoc')) {
                Collab::replaceOrDrop($note);
            }

            // What it links to, for the pages linked to to know of
            if ($note->wasChanged('content') || $note->wasRecentlyCreated) {
                PageLinks::sync($note);
            }

            // The notes it is shown in say it as it is now
            if ($note->synced && $note->wasChanged('content')) {
                SyncedBlocks::tellUses($note);
            }

            // Links that were waiting for a page of its name
            if (! $note->synced && ($note->wasRecentlyCreated || $note->wasChanged('title'))) {
                PageLinks::connectWaiting($note);
            }

            // History, however the words were saved: typed alone on its page,
            // together through the collaboration server, or over MCP
            if ($note->wasChanged('content')) {
                $note->snapshotIfDue();
            }
        });

        static::deleted(function (Note $note) {
            Live::tell(new Deleted($note));

            if ($note->synced) {
                SyncedBlocks::tellUses($note);
            }
        });
    }

    /**
     * What it said before the change being saved.
     *
     * @return array<string, mixed>|null
     */
    private static function keptContent(Note $note): ?array
    {
        $kept = $note->exists ? $note->getOriginal('content') : null;

        return is_array($kept) ? $kept : null;
    }

    /**
     * What it says with the words of each synced block it shows in their
     * place: to read, not to write back (SyncedBlocks::opened).
     *
     * @return array<string, mixed>|null
     */
    public function openedContent(?User $reader = null): ?array
    {
        return SyncedBlocks::refs($this->content) === []
            ? $this->content
            : SyncedBlocks::opened($this->content, $this->owner(), $reader);
    }

    /** The searchable text copy of what it says, its synced blocks' words with it. */
    public function writtenOut(): ?string
    {
        return $this->content ? TiptapMarkdown::toMarkdown($this->openedContent()) : null;
    }

    /** Its public link, while it is shared; null while it isn't. */
    public function shareUrl(): ?string
    {
        return $this->share_token !== null ? PublicLink::to('notes.public', $this->share_token) : null;
    }

    /**
     * Its content as a public reader is given it: each Drive file it shows
     * -- a picture, a model -- fetched through its link, which serves only
     * the files the note has in it.
     *
     * @return array<string, mixed>|null
     */
    public function sharedContent(): ?array
    {
        if ($this->content === null || $this->share_token === null) {
            return $this->content;
        }

        $json = (string) json_encode($this->openedContent(), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $shared = (string) preg_replace('#(?<![\w/])/drive/files/([A-Za-z0-9]+)(?:/(?:original|raw))?#', '/shared/notes/'.$this->share_token.'/files/$1', $json);

        return json_decode($shared, true);
    }

    /** Whether a Drive file is one the note shows, so its public readers may have it. */
    public function shows(string $fileRef): bool
    {
        return str_contains((string) json_encode($this->openedContent(), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), '/drive/files/'.$fileRef);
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
            'is_wide' => 'boolean',
            'synced' => 'boolean',
            'shared_at' => 'datetime',
            // Its PDF's own header and footer, and page numbers (NotePdfMarginsController)
            'pdf_margins' => 'array',
        ];
    }

    /**
     * Get the folder the note is filed in, if any.
     *
     * @return BelongsTo<NoteFolder, $this>
     */
    public function folder(): BelongsTo
    {
        return $this->belongsTo(NoteFolder::class, 'folder_id');
    }

    /**
     * Get the snapshots of the note's past states, newest first.
     *
     * @return HasMany<NoteVersion, $this>
     */
    public function versions(): HasMany
    {
        return $this->hasMany(NoteVersion::class)->latest('id');
    }

    /**
     * Snapshot the note as it is now. Unpinned snapshots beyond the newest
     * NoteVersion::KEEP_UNPINNED are pruned; pinned ones never are.
     */
    public function snapshot(bool $pinned = false, ?string $label = null, ?string $via = null, ?CarbonInterface $at = null): NoteVersion
    {
        $last = $this->versions()->first();

        $version = $this->versions()->make([
            'title' => $this->title,
            'content' => $this->content,
            'pinned_at' => $pinned ? now() : null,
            'label' => $pinned ? $label : null,
            // Who saved what it holds, how, and how much of it that changed
            'user_id' => $this->updated_by,
            'via' => $via ?? $this->saved_via,
            'blocks' => NoteBlocks::changeCount(NoteBlocks::changes($last?->content, $this->content)),
        ]);
        $version->created_at = Carbon::instance($at ?? now());
        $version->save();

        $stale = $this->versions()->whereNull('pinned_at')->skip(NoteVersion::KEEP_UNPINNED)->take(PHP_INT_MAX)->pluck('id');
        NoteVersion::whereIn('id', $stale)->delete();

        return $version;
    }

    /**
     * A version holding the note exactly as it is now, for an MCP session
     * to ask later what changed since: the newest, when it says the same,
     * or one kept now.
     */
    public function versionNow(): NoteVersion
    {
        $last = $this->versions()->first();

        if ($last && $last->title === $this->title && NoteBlocks::same($last->content, $this->content)) {
            return $last;
        }

        // As it was saved: asked for "since" that time, this is where it starts
        return $this->snapshot(at: $this->updated_at);
    }

    /**
     * Snapshot the note unless it was snapshotted a moment ago, so autosave
     * leaves one version per stretch of editing rather than one per keystroke.
     */
    public function snapshotIfDue(): void
    {
        $last = $this->versions()->first();

        if (! $last || $last->created_at->lte(now()->subMinutes(NoteVersion::INTERVAL_MINUTES))) {
            $this->snapshot();
        }
    }
}
