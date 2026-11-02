<?php

namespace App\Models\Drive;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One time speech-to-text made a Drive recording out (Transcribing): what it
 * heard, by which model, in which language -- never changed after -- and,
 * once the recording has a ground truth (Transcript::truth), how far from it
 * (TranscriptMeasure).
 *
 * @property int $id
 * @property int $drive_file_id
 * @property string|null $model
 * @property string|null $language
 * @property string|null $backend
 * @property int|null $duration_ms
 * @property string|null $text
 * @property int|null $requested_by
 * @property Carbon|null $finished_at
 * @property array{cer: float|null, wer: float|null, chars: int, words: int, char_errors: int, word_errors: int, truth_at: string|null, checked: bool}|null $measure
 * @property string|null $diff
 * @property Carbon|null $measured_at
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['model', 'language', 'backend', 'duration_ms', 'text', 'requested_by', 'finished_at', 'measure', 'diff', 'measured_at'])]
class TranscriptRun extends Model
{
    protected $table = 'drive_transcript_runs';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'duration_ms' => 'integer',
            'finished_at' => 'datetime',
            'measure' => 'array',
            'measured_at' => 'datetime',
        ];
    }

    /**
     * @return BelongsTo<DriveFile, $this>
     */
    public function file(): BelongsTo
    {
        return $this->belongsTo(DriveFile::class, 'drive_file_id');
    }

    /**
     * The shape the client sees, without its words or its diff.
     *
     * @return array<string, mixed>
     */
    public function card(): array
    {
        return [
            'id' => $this->id,
            'model' => $this->model,
            'language' => $this->language,
            'backend' => $this->backend,
            'finished_at' => $this->finished_at,
            'measure' => $this->measure,
            'measured_at' => $this->measured_at,
        ];
    }
}
