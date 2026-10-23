<?php

namespace App\Models\Drive;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * What a Drive recording says, made out by speech-to-text (Transcribing):
 * waiting its turn, working (how far, and the words so far), done, or failed
 * (and why).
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
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['state', 'progress', 'language', 'duration_ms', 'text', 'error', 'requested_by', 'started_at', 'finished_at'])]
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

    /**
     * The shape the client sees.
     *
     * @return array<string, mixed>
     */
    public function card(): array
    {
        return [
            'state' => $this->state,
            'progress' => $this->progress,
            'language' => $this->language,
            'duration_ms' => $this->duration_ms,
            'text' => $this->text,
            'error' => $this->error,
            'finished_at' => $this->finished_at,
        ];
    }
}
