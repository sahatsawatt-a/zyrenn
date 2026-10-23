<?php

namespace App\Models\Voice;

use App\Models\Drive\DriveFile;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One sentence of a voice, recorded (#87): the recording in its person's
 * Drive, and how it was checked -- long enough, loud enough, not clipped, and
 * saying what it should, as speech-to-text heard it.
 *
 * @property int $id
 * @property int $voice_id
 * @property int $n
 * @property string $lang
 * @property string $text
 * @property int|null $drive_file_id
 * @property string $state
 * @property float|null $seconds
 * @property string|null $heard
 * @property float|null $cer
 * @property list<string>|null $problems
 * @property bool $learnt_from
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 * @property-read Voice $voice
 * @property-read DriveFile|null $file
 */
#[Fillable(['n', 'lang', 'text', 'drive_file_id', 'state', 'seconds', 'heard', 'cer', 'problems', 'learnt_from'])]
class VoiceTake extends Model
{
    public const CHECKING = 'checking';

    public const KEPT = 'kept';

    /** It should be said again: what is wrong is in problems. */
    public const AGAIN = 'again';

    /** It could not be checked: what went wrong is in problems. */
    public const FAILED = 'failed';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'n' => 'integer',
            'seconds' => 'float',
            'cer' => 'float',
            'problems' => 'array',
            'learnt_from' => 'boolean',
        ];
    }

    /**
     * @return BelongsTo<Voice, $this>
     */
    public function voice(): BelongsTo
    {
        return $this->belongsTo(Voice::class);
    }

    /**
     * @return BelongsTo<DriveFile, $this>
     */
    public function file(): BelongsTo
    {
        return $this->belongsTo(DriveFile::class, 'drive_file_id');
    }
}
