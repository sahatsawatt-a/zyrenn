<?php

namespace App\Models\Lab;

use App\Models\Concerns\HasRefId;
use App\Models\Drive\DriveFile;
use App\Models\User;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A video downloaded from a link in the Lab's Videos tab (#185): the
 * downloader (docker/video) fetches it, App\Jobs\DownloadVideo follows it
 * there and keeps it in its person's Drive, in Downloads. Theirs alone.
 *
 * @property int $id
 * @property string $ref_id
 * @property int $user_id
 * @property string $url
 * @property string $quality best, a resolution ("1080") or audio
 * @property string|null $title
 * @property string|null $uploader
 * @property int|null $duration seconds
 * @property string|null $picture
 * @property string $status
 * @property int $percent
 * @property array{stage?: string|null, speed?: int|null, eta?: int|null}|null $progress
 * @property string|null $job the downloader's own id for it
 * @property int|null $drive_file_id
 * @property string|null $error
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 * @property-read User $user
 * @property-read DriveFile|null $driveFile
 */
#[Fillable(['url', 'quality', 'title', 'uploader', 'duration', 'picture', 'status', 'percent', 'progress', 'job', 'drive_file_id', 'error'])]
class VideoDownload extends Model
{
    use HasRefId;

    public const WAITING = 'waiting';

    public const DOWNLOADING = 'downloading';

    /** Downloaded, and being put into the Drive. */
    public const SAVING = 'saving';

    public const DONE = 'done';

    public const FAILED = 'failed';

    public const STOPPED = 'stopped';

    /** The qualities one may ask for: the best there is, up to a resolution (720: its short side), or the sound alone. */
    public const QUALITY = '/^(best|audio|[1-9][0-9]{1,3})$/';

    /** Where in its person's Drive it is kept. */
    public const FOLDER = 'Downloads';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'duration' => 'integer',
            'percent' => 'integer',
            'progress' => 'array',
        ];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<DriveFile, $this> */
    public function driveFile(): BelongsTo
    {
        return $this->belongsTo(DriveFile::class);
    }

    /** Still on its way: stopping it means something. */
    public function going(): bool
    {
        return in_array($this->status, [self::WAITING, self::DOWNLOADING, self::SAVING], true);
    }
}
