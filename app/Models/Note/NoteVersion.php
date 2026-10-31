<?php

namespace App\Models\Note;

use App\Models\Concerns\HasRefId;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * @property int $id
 * @property string $ref_id
 * @property int $note_id
 * @property int|null $user_id who saved what it holds
 * @property string|null $via how that was saved: one of NoteVersion::VIAS
 * @property int|null $blocks how many blocks it changed from the version before it
 * @property string $title
 * @property array<string, mixed>|null $content
 * @property CarbonInterface|null $pinned_at immutable, as the app makes every date
 * @property string|null $label
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['title', 'content', 'pinned_at', 'label', 'user_id', 'via', 'blocks'])]
class NoteVersion extends Model
{
    use HasRefId;

    /**
     * Unpinned versions kept per note; older ones are pruned.
     */
    public const KEEP_UNPINNED = 50;

    /**
     * Minutes between automatic snapshots while a note is being edited.
     */
    public const INTERVAL_MINUTES = 10;

    /**
     * How what a version holds was saved: typed in the note's page (alone or
     * together), over MCP, by a workflow, or put back from a version.
     * Anything else -- a move, a rename from a list -- is "app".
     */
    public const VIAS = ['editor', 'mcp', 'workflow', 'restore', 'app'];

    /** The key in Laravel's Context that says how the note being saved is saved. */
    public const VIA_CONTEXT = 'note.saved_via';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'content' => 'array',
            'pinned_at' => 'datetime',
        ];
    }

    /**
     * @return BelongsTo<Note, $this>
     */
    public function note(): BelongsTo
    {
        return $this->belongsTo(Note::class);
    }

    /**
     * Who saved it and how, and how much it changed, in a few words for its
     * history: "Test User, over MCP · 2 blocks changed". Null when nothing
     * of that was kept (a version from before it was).
     */
    public function savedWords(): ?string
    {
        $how = match ($this->via) {
            'editor' => 'in the editor',
            'mcp' => 'over MCP',
            'workflow' => 'by a workflow',
            'restore' => 'put back from a version',
            'app' => 'in the app',
            default => null,
        };
        $who = collect([$this->user?->name, $how])->filter()->implode(', ');
        $changed = match ($this->blocks) {
            null => null,
            0 => 'nothing changed',
            1 => '1 block changed',
            default => "{$this->blocks} blocks changed",
        };
        $words = collect([$who, $changed])->filter()->implode(' · ');

        return $words === '' ? null : $words;
    }

    /**
     * Who saved what it holds.
     *
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
