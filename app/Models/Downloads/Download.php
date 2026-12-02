<?php

namespace App\Models\Downloads;

use App\Models\Concerns\HasRefId;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\User;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Something downloaded from a link in the Downloader app (#185, #199): a
 * video (with its cover picture, when asked), its sound, or a post's photos.
 * The downloader (docker/video) fetches it, App\Jobs\DownloadFromLink
 * follows it there and keeps it in its person's Drive, in Downloads -- a
 * post's pieces in a folder of their own there. Theirs alone.
 *
 * @property int $id
 * @property string $ref_id
 * @property int $user_id
 * @property string $url
 * @property string $quality best, a resolution ("1080"), audio, or post (every piece of a post)
 * @property bool $cover the video's cover picture kept beside it
 * @property string|null $title
 * @property string|null $uploader
 * @property int|null $duration seconds
 * @property string|null $picture
 * @property string $status
 * @property int $percent
 * @property array{stage?: string|null, speed?: int|null, eta?: int|null, kept?: int, of?: int}|null $progress
 * @property string|null $job the downloader's own id for it
 * @property int|null $drive_file_id the (first) file it made
 * @property int|null $drive_folder_id where its files went
 * @property int $file_count
 * @property int|null $bytes its files together
 * @property string|null $error
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 * @property-read User $user
 * @property-read DriveFile|null $driveFile
 * @property-read DriveFolder|null $driveFolder
 */
#[Fillable(['url', 'quality', 'cover', 'title', 'uploader', 'duration', 'picture', 'status', 'percent', 'progress', 'job', 'drive_file_id', 'drive_folder_id', 'file_count', 'bytes', 'error'])]
class Download extends Model
{
    use HasRefId;

    public const WAITING = 'waiting';

    public const DOWNLOADING = 'downloading';

    /** Downloaded, and being put into the Drive. */
    public const SAVING = 'saving';

    public const DONE = 'done';

    public const FAILED = 'failed';

    public const STOPPED = 'stopped';

    /**
     * The qualities one may ask for: the best there is, up to a resolution
     * (720: its short side), the sound alone, or every piece of a post.
     */
    public const QUALITY = '/^(best|audio|post|[1-9][0-9]{1,3})$/';

    /** Every piece of a post: its photos at full size, its videos at their best. */
    public const POST = 'post';

    /** Where in its person's Drive it is kept. */
    public const FOLDER = 'Downloads';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'cover' => 'boolean',
            'duration' => 'integer',
            'file_count' => 'integer',
            'bytes' => 'integer',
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

    /** @return BelongsTo<DriveFolder, $this> */
    public function driveFolder(): BelongsTo
    {
        return $this->belongsTo(DriveFolder::class);
    }

    public function isPost(): bool
    {
        return $this->quality === self::POST;
    }

    /** Still on its way: stopping it means something. */
    public function going(): bool
    {
        return in_array($this->status, [self::WAITING, self::DOWNLOADING, self::SAVING], true);
    }
}
