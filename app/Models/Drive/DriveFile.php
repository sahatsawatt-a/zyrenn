<?php

namespace App\Models\Drive;

use App\Jobs\MakePictureVector;
use App\Jobs\MakePlayableCopy;
use App\Jobs\MakeVideoMp4;
use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\RecordsEditor;
use App\Models\Concerns\TellsLists;
use App\Models\Owner;
use App\Models\User;
use App\Support\Drive\PdfExtracting;
use App\Support\Drive\PictureLooks;
use App\Support\Drive\PlayableCopy;
use App\Support\Drive\PublicFiles;
use App\Support\Drive\Thumbnails;
use App\Support\Drive\VideoMp4;
use App\Support\Live\Listed;
use App\Support\Spreadsheet\DriveSheets;
use App\Support\Spreadsheet\SheetLive;
use App\Support\Workflow\Inbound\DriveWatch;
use Database\Factories\Drive\DriveFileFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * A file in a user's or a project's Drive. The bytes live on the private
 * `local` disk and are only ever streamed back, through the drive.files.show
 * route, to whoever may see them.
 *
 * @property int $id
 * @property string $ref_id
 * @property int|null $folder_id
 * @property string $name
 * @property string $path
 * @property string|null $play_path
 * @property string|null $play_state
 * @property string|null $mime
 * @property string|null $ext
 * @property int $size
 * @property int|null $width a picture's, in pixels, the right way up as it is shown
 * @property int|null $height
 * @property string|null $sha256
 * @property string $kind
 * @property int|null $source_id
 * @property int|null $edits_count
 * @property array<string, mixed>|null $edit
 * @property string|null $share_token the secret in its link for anyone, while it is shared (shared())
 * @property Carbon|null $share_until when that link stops working; null for no end
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 * @property Carbon|null $deleted_at
 */
#[Fillable(['name', 'folder_id', 'path', 'mime', 'ext', 'size', 'sha256', 'kind', 'source_id', 'edit'])]
class DriveFile extends Model
{
    /** @use HasFactory<DriveFileFactory> */
    use BelongsToOwner, HasFactory, HasRefId, RecordsEditor, SoftDeletes, TellsLists;

    /** How long a deleted file waits in the trash before its bytes go. */
    public const TRASH_DAYS = 30;

    public const DISK = 'local';

    /**
     * Images the browser can show in an <img>. SVG is safe there: scripts in
     * an image context never run.
     */
    public const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml'];

    /**
     * Videos a browser's <video> can play: MP4 (and its M4V and QuickTime
     * cousins, which hold the same H.264 inside), WebM and Ogg -- and MKV and
     * AVI, which are played from their copy.
     */
    public const VIDEO_MIMES = ['video/mp4', 'video/x-m4v', 'video/quicktime', 'video/webm', 'video/ogg', ...self::REPACKED_MIMES];

    /** Videos no browser plays as they are, kept with a copy that it does (PlayableCopy): MKV, AVI. */
    public const REPACKED_MIMES = ['video/x-matroska', 'video/x-msvideo', 'video/avi'];

    /**
     * 3D models the app can show and turn (resources/js/lib/models.ts), told
     * by their extension: their mime types are many, and often just text or
     * a zip.
     */
    public const MODEL_EXTENSIONS = ['stl', 'glb', 'gltf', 'obj', '3mf', 'ply'];

    /**
     * The largest upload by the public address, in kilobytes: on the
     * machine's own network (localhost, the home network) there is none
     * (docker/php/uploads.ini, docker/nginx/app.conf).
     */
    public const MAX_KB = 512000;

    /**
     * The rule an upload's size keeps to, for the address it came in by:
     * at most MAX_KB by the public one, anything on the machine's own network.
     *
     * @return list<string>
     */
    public static function sizeRule(Request $request): array
    {
        return PublicFiles::isPublic($request) ? ['max:'.self::MAX_KB] : [];
    }

    protected static function booted(): void
    {
        // How large a picture is, kept with its bytes: whatever shows it
        // leaves its room before it has come (PictureSizes)
        static::saving(function (DriveFile $file) {
            if ($file->isDirty('path')) {
                [$file->width, $file->height] = ($file->kind === 'image' ? Thumbnails::sizeOf($file) : null) ?? [null, null];
            }
        });

        // A WebM video is made MP4 once it is in, however it came
        static::created(function (DriveFile $file) {
            DriveWatch::came($file);

            if (VideoMp4::wanted($file)) {
                MakeVideoMp4::dispatch($file->id)->afterCommit();
            }

            // A PDF is taken apart, its text and its pictures, once it is in (#77)
            if (PdfExtracting::wanted($file)) {
                PdfExtracting::start($file);
            }

            // A picture is looked at for "Find similar" once it is in
            if (PictureLooks::wanted($file)) {
                MakePictureVector::dispatch($file->id)->afterCommit();
            }

            // A video some browsers can't show is given a copy they can
            if (PlayableCopy::wanted($file)) {
                $file->forceFill(['play_state' => PlayableCopy::MAKING])->saveQuietly();
                MakePlayableCopy::dispatch($file->id)->afterCommit();
            }
        });

        // ...and again when its bytes are other ones
        static::updated(function (DriveFile $file) {
            // A spreadsheet open in the Spreadsheets app shows its new bytes, however they came
            if ($file->wasChanged('path') && DriveSheets::wanted($file)) {
                SheetLive::version($file);
            }

            if ($file->wasChanged('path') && PictureLooks::wanted($file)) {
                MakePictureVector::dispatch($file->id)->afterCommit();
            }

            // A copy of other bytes is no copy of these
            if ($file->wasChanged('path') && $file->play_path !== null) {
                PlayableCopy::forget($file);
            }

            if ($file->wasChanged('path') && PlayableCopy::wanted($file)) {
                $file->forceFill(['play_state' => PlayableCopy::MAKING])->saveQuietly();
                MakePlayableCopy::dispatch($file->id)->afterCommit();
            }
        });

        // Back from the trash: the lists showing it follow
        static::restored(fn (DriveFile $file) => Listed::changed($file));
        // Back from the trash, it isn't shared: a link it had before stays dead
        static::restored(fn (DriveFile $file) => $file->share_token === null
            || $file->forceFill(['share_token' => null, 'share_until' => null])->saveQuietly());

        // Deleting puts it in the trash; its bytes go when it goes for good
        static::forceDeleted(function (DriveFile $file) {
            Storage::disk(self::DISK)->delete($file->path);
            PlayableCopy::forget($file);
            Thumbnails::forget($file);
            PdfExtracting::forget($file);
            DriveSheets::forget($file);
        });
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'edit' => 'array',
            'share_until' => 'datetime',
        ];
    }

    /**
     * Its link for anyone, and until when (null: no end) -- or null when it
     * isn't shared (Drive\DriveShareController).
     *
     * @return array{url: string, until: string|null, ended: bool}|null
     */
    public function shared(): ?array
    {
        return $this->share_token === null ? null : [
            'url' => route('drive.files.public', $this->share_token),
            'until' => $this->share_until?->toIso8601String(),
            'ended' => (bool) $this->share_until?->isPast(),
        ];
    }

    /**
     * @return BelongsTo<DriveFolder, $this>
     */
    public function folder(): BelongsTo
    {
        return $this->belongsTo(DriveFolder::class, 'folder_id');
    }

    /**
     * The picture this one was made from in the photo editor.
     *
     * @return BelongsTo<DriveFile, $this>
     */
    public function source(): BelongsTo
    {
        return $this->belongsTo(self::class, 'source_id');
    }

    /**
     * The pictures made from this one in the photo editor.
     *
     * @return HasMany<DriveFile, $this>
     */
    public function edits(): HasMany
    {
        return $this->hasMany(self::class, 'source_id');
    }

    /**
     * How the picture looks to the picture model, for "Find similar".
     *
     * @return HasOne<PictureVector, $this>
     */
    public function pictureVector(): HasOne
    {
        return $this->hasOne(PictureVector::class, 'drive_file_id');
    }

    /**
     * What the recording says, once it has been asked for (Transcribing).
     *
     * @return HasOne<Transcript, $this>
     */
    public function transcript(): HasOne
    {
        return $this->hasOne(Transcript::class, 'drive_file_id');
    }

    /**
     * A PDF taken apart: its text and the pictures it holds (#77).
     *
     * @return HasOne<PdfExtract, $this>
     */
    public function pdfExtract(): HasOne
    {
        return $this->hasOne(PdfExtract::class, 'drive_file_id');
    }

    /**
     * Each time speech-to-text made it out, the latest first.
     *
     * @return HasMany<TranscriptRun, $this>
     */
    public function transcriptRuns(): HasMany
    {
        return $this->hasMany(TranscriptRun::class, 'drive_file_id')->latest('finished_at')->latest('id');
    }

    /**
     * Store an upload in the owner's Drive, as uploaded by $by.
     */
    public static function store(UploadedFile $upload, Owner $owner, ?DriveFolder $folder = null, ?User $by = null, ?string $name = null): self
    {
        $ext = strtolower($upload->getClientOriginalExtension() ?: $upload->guessExtension() ?: 'bin');
        $mime = $upload->getMimeType() ?: $upload->getClientMimeType();
        // Read before it is moved: its bytes known again, under any name
        $sha256 = hash_file('sha256', (string) $upload->getRealPath()) ?: null;
        $path = $upload->storeAs($owner->driveDirectory(), Str::random(32).'.'.$ext, self::DISK);

        $file = new self([
            'folder_id' => $folder?->id,
            'name' => $name ?? $upload->getClientOriginalName(),
            'path' => $path,
            'mime' => $mime,
            'ext' => $ext,
            'size' => $upload->getSize(),
            'sha256' => $sha256,
            'kind' => self::kindFor($mime, $ext),
        ]);
        $file->created_by = $by?->id;
        $owner->driveFiles()->save($file);

        return $file;
    }

    /**
     * Another file of the same owner with the same bytes, if there is one:
     * the oldest, for "the same as …".
     */
    public function twin(): ?self
    {
        if ($this->sha256 === null) {
            return null;
        }

        return self::query()
            ->where('sha256', $this->sha256)
            ->where('user_id', $this->user_id)
            ->where('project_id', $this->project_id)
            ->whereKeyNot($this->id)
            ->oldest('id')
            ->first();
    }

    /**
     * New bytes for this file, from `$upload`: kept under its name, in its
     * folder, by its link, so every note and board showing it shows them.
     * What was made of the old bytes (a transcript) goes with them.
     */
    public function replaceWith(UploadedFile $upload, bool $keepOld = false): self
    {
        $ext = strtolower($upload->getClientOriginalExtension() ?: $upload->guessExtension() ?: 'bin');
        $mime = $upload->getMimeType() ?: $upload->getClientMimeType();
        $sha256 = hash_file('sha256', (string) $upload->getRealPath()) ?: null;
        $old = $this->path;
        $directory = dirname($old) === '.' ? '' : dirname($old);
        $path = $upload->storeAs($directory, Str::random(32).'.'.$ext, self::DISK);

        $this->transcript()->delete();
        $this->transcriptRuns()->delete();
        $this->pdfExtract()->delete();
        PdfExtracting::forget($this);
        Thumbnails::forget($this);
        $this->forceFill([
            'path' => $path,
            'mime' => $mime,
            'ext' => $ext,
            'size' => $upload->getSize(),
            'sha256' => $sha256,
            'kind' => self::kindFor($mime, $ext),
        ])->save();

        // The old bytes let go of a while later: someone may be part way
        // through fetching them. Not when they are its original's now.
        if (! $keepOld) {
            dispatch(fn () => Storage::disk(self::DISK)->delete($old))->delay(now()->addMinutes(10));
        }

        return $this;
    }

    /**
     * The first time a file is changed in place -- a photo or a spreadsheet
     * edited -- its bytes as they were are kept under a file of their own,
     * "<name> (original)", which it then points to (`source`). Whether one
     * was kept now: then its old bytes are the original's, not to delete.
     */
    public function keepOriginal(): bool
    {
        if ($this->source_id !== null) {
            return false;
        }

        $original = $this->replicate(['ref_id', 'source_id', 'edit']);
        $original->name = self::freeName($this->owner(), $this->folder_id, pathinfo($this->name, PATHINFO_FILENAME).' (original)', $this->ext ?? 'bin');
        $original->save();
        $this->source_id = $original->id;

        return true;
    }

    /**
     * Store bytes already on this machine -- fetched, or written here, not
     * sent as a PHP upload -- under a name. The caller deletes $path after.
     */
    public static function keep(string $path, string $name, Owner $owner, ?DriveFolder $folder = null, ?User $by = null): self
    {
        // test: true -- these bytes never came through PHP's upload handling
        return self::store(new UploadedFile($path, $name, mime_content_type($path) ?: null, null, true), $owner, $folder, $by);
    }

    /**
     * A name no other file in the folder has: the name as it is, or with a
     * number after it -- "Photo (edited)", "Photo (edited 2)", ...
     */
    public static function freeName(Owner $owner, ?int $folderId, string $base, string $ext): string
    {
        // Every name it might be: "Photo (edited" covers "(edited)" and "(edited 2)"
        $stem = str_ends_with($base, ')') ? substr($base, 0, -1) : $base;
        $like = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], mb_strtolower($stem)).'%';
        $taken = $owner->driveFiles()
            ->where('folder_id', $folderId)
            ->whereRaw('lower(name) like ?', [$like])
            ->pluck('name')
            ->map(fn (string $name) => mb_strtolower($name))
            ->all();

        // The number inside the brackets when the name ends in them: "(edited 2)"
        $withNumber = fn (int $n) => str_ends_with($base, ')')
            ? substr($base, 0, -1)." {$n})"
            : "{$base} {$n}";

        for ($n = 1; ; $n++) {
            $name = ($n === 1 ? $base : $withNumber($n)).'.'.$ext;

            if (! in_array(mb_strtolower($name), $taken, true)) {
                return $name;
            }
        }
    }

    /**
     * Only the file name itself, so nothing can aim a file at a path of its
     * choosing; "" when what is left is not a usable name.
     */
    public static function nameOnly(string $name): string
    {
        $name = mb_substr(basename(str_replace('\\', '/', trim($name))), 0, 255);

        return in_array($name, ['.', '..'], true) ? '' : $name;
    }

    /**
     * Bucket a file by its mime type (preferred) or extension.
     */
    public static function kindFor(?string $mime, ?string $ext): string
    {
        $mime = strtolower((string) $mime);
        $ext = strtolower((string) $ext);

        return match (true) {
            $mime === 'application/pdf' || $ext === 'pdf' => 'pdf',
            // Before text/: an ASCII STL or an OBJ reads as text/plain
            in_array($ext, self::MODEL_EXTENSIONS, true) => 'model',
            // A layered picture (OpenRaster) is a zip, opened in the photo editor
            $ext === 'ora' => 'other',
            str_starts_with($mime, 'image/') => 'image',
            str_starts_with($mime, 'audio/') => 'audio',
            str_starts_with($mime, 'video/') => 'video',
            str_starts_with($mime, 'text/') || in_array($ext, ['doc', 'docx', 'md', 'rtf', 'odt', 'ppt', 'pptx', 'xls', 'xlsx', 'csv'], true) => 'doc',
            in_array($ext, ['zip', 'rar', '7z', 'tar', 'gz', 'bz2'], true) => 'archive',
            default => 'other',
        };
    }

    /**
     * Whether the file can be placed in a note as an image.
     */
    public function isImage(): bool
    {
        return in_array($this->mime, self::IMAGE_MIMES, true);
    }

    /**
     * Whether the file can be played in a note, on a board or in the Drive.
     */
    public function isVideo(): bool
    {
        return in_array($this->mime, self::VIDEO_MIMES, true);
    }

    /**
     * The URL the file is served from.
     */
    public function url(): string
    {
        // The address worked out once, each file's ref_id put in: route() for
        // every file took ~35 µs, a third of what a Drive list spends on a card
        static $address = null;
        $address ??= route('drive.files.show', ['file' => 'REF_ID'], absolute: false);

        return str_replace('REF_ID', $this->ref_id, $address);
    }

    /**
     * Whether another file is in the same Drive as this one.
     */
    private function sameOwner(?self $other): bool
    {
        return $other !== null
            && $other->user_id === $this->user_id
            && $other->project_id === $this->project_id;
    }

    /** How many days it has left in the trash. */
    public function trashDaysLeft(): int
    {
        return $this->deleted_at === null
            ? self::TRASH_DAYS
            : max(0, self::TRASH_DAYS - (int) floor($this->deleted_at->diffInDays(now())));
    }

    /**
     * The shape the client sees.
     *
     * @return array<string, mixed>
     */
    public function card(): array
    {
        return [
            'ref_id' => $this->ref_id,
            'name' => $this->name,
            'kind' => $this->kind,
            'mime' => $this->mime,
            'size' => $this->size,
            'is_image' => $this->isImage(),
            'is_video' => $this->isVideo(),
            'url' => $this->url(),
            // A spreadsheet, opened in the Drive's own viewer and editor
            ...(DriveSheets::wanted($this) ? ['sheet' => true] : []),
            // A layered picture (.ora), opened in the photo editor
            ...($this->ext === 'ora' ? ['layered' => true] : []),
            // A video's copy that every browser plays: being made, ready, or failed
            ...($this->isVideo() ? ['play' => $this->play_state] : []),
            'created_at' => $this->created_at,
            // When the Drive is listed: which original an edited copy came
            // from, and how many copies an original has -- in the same Drive
            ...($this->relationLoaded('source') ? ['edited_from' => $this->sameOwner($this->source) ? $this->source->only(['ref_id', 'name']) : null] : []),
            ...(isset($this->edits_count) ? ['edits_count' => (int) $this->edits_count] : []),
            // Shared with anyone who has its link, and until when
            ...($this->share_token !== null ? ['shared' => $this->shared()] : []),
            // A PDF's text and pictures, how far they have got, when the Drive is listed (#77)
            ...($this->relationLoaded('pdfExtract') ? ['pdf' => $this->pdfExtract?->only(['state', 'kind'])] : []),
            // A recording's transcript, how far it has got, when the Drive is listed
            ...($this->relationLoaded('transcript') ? ['transcript' => $this->transcript === null ? null : [
                ...$this->transcript->only(['state', 'progress']),
                // Checked to the end: shown to everyone who can see the file
                'checked' => $this->transcript->checked(),
            ]] : []),
        ];
    }
}
