<?php

namespace App\Models\Board;

use App\Models\Concerns\HasRefId;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A board as it was: taken as it is edited, pinned to keep, or kept before
 * a save took a lot away at once -- with why (#66).
 *
 * @property int $id
 * @property string $ref_id
 * @property int $board_id
 * @property string $title
 * @property array<string, mixed>|null $content
 * @property string|null $reason
 * @property CarbonInterface|null $pinned_at immutable, as the app makes every date
 * @property string|null $label
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['title', 'content', 'reason', 'pinned_at', 'label'])]
class BoardVersion extends Model
{
    use HasRefId;

    /** Unpinned versions kept per board; older ones are pruned. */
    public const KEEP_UNPINNED = 50;

    /** Minutes between versions taken while a board is being edited. */
    public const INTERVAL_MINUTES = 10;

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
     * @return BelongsTo<Board, $this>
     */
    public function board(): BelongsTo
    {
        return $this->belongsTo(Board::class);
    }

    /**
     * A version as the History panel and MCP are given it.
     *
     * @return array<string, mixed>
     */
    public function shown(): array
    {
        return [
            'ref_id' => $this->ref_id,
            'title' => $this->title,
            'items' => count((array) ($this->content['items'] ?? [])),
            'reason' => $this->reason,
            'pinned' => $this->pinned_at !== null,
            'label' => $this->label,
            'created_at' => $this->created_at,
        ];
    }
}
