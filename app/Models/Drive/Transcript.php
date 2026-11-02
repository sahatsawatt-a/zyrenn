<?php

namespace App\Models\Drive;

use App\Models\User;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * What a Drive recording says, made out by speech-to-text (Transcribing):
 * waiting its turn, working (how far, and the words so far), done, or failed
 * (and why). Its words can be put right by hand into its ground truth, kept
 * apart from what was heard: what each run of speech-to-text heard is a
 * TranscriptRun, measured against the truth.
 *
 * @property int $id
 * @property int $drive_file_id
 * @property string $state
 * @property int $progress
 * @property string|null $language
 * @property int|null $duration_ms
 * @property string|null $text
 * @property string|null $error
 * @property int|null $requested_by
 * @property Carbon|null $started_at
 * @property Carbon|null $finished_at
 * @property string|null $truth
 * @property Carbon|null $truth_at
 * @property int|null $truth_by
 * @property Carbon|null $truth_checked_at
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['state', 'progress', 'language', 'duration_ms', 'text', 'error', 'requested_by', 'started_at', 'finished_at', 'truth', 'truth_at', 'truth_by', 'truth_checked_at'])]
class Transcript extends Model
{
    public const WAITING = 'waiting';

    public const WORKING = 'working';

    public const DONE = 'done';

    public const FAILED = 'failed';

    protected $table = 'drive_transcripts';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'progress' => 'integer',
            'duration_ms' => 'integer',
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
            'truth_at' => 'datetime',
            'truth_checked_at' => 'datetime',
        ];
    }

    /**
     * @return BelongsTo<DriveFile, $this>
     */
    public function file(): BelongsTo
    {
        return $this->belongsTo(DriveFile::class, 'drive_file_id');
    }

    /** Whether it is still to finish: waiting its turn, or working. */
    public function going(): bool
    {
        return in_array($this->state, [self::WAITING, self::WORKING], true);
    }

    /** Its words as they stand: the ground truth once there is one, else what was heard. */
    public function words(): ?string
    {
        return $this->truth ?? $this->text;
    }

    /** Whether its words were gone over to the end, and can be shared. */
    public function checked(): bool
    {
        return $this->truth_checked_at !== null;
    }

    /** Who is putting its words right: whoever last saved them, else whoever asked for it. */
    public function checkerName(): ?string
    {
        $id = $this->truth_by ?? $this->requested_by;

        return $id === null ? null : User::query()->whereKey($id)->value('name');
    }

    /**
     * The shape the client sees. Held back from someone who can only look,
     * until its words are checked to the end: what state it is in, and who
     * is putting it right, but not the words.
     *
     * @return array<string, mixed>
     */
    public function card(bool $held = false): array
    {
        if ($held) {
            return [
                'state' => $this->state,
                'progress' => $this->progress,
                'language' => $this->language,
                'duration_ms' => $this->duration_ms,
                'text' => null,
                'error' => null,
                'finished_at' => $this->finished_at,
                'truth_at' => null,
                'truth_checked_at' => null,
                'held' => true,
                'held_by' => $this->checkerName(),
            ];
        }

        return [
            'state' => $this->state,
            'progress' => $this->progress,
            'language' => $this->language,
            'duration_ms' => $this->duration_ms,
            // Its words as they stand, and what the latest run heard while it works
            'text' => $this->going() ? $this->text : $this->words(),
            'error' => $this->error,
            'finished_at' => $this->finished_at,
            'truth_at' => $this->truth_at,
            'truth_checked_at' => $this->truth_checked_at,
        ];
    }
}
