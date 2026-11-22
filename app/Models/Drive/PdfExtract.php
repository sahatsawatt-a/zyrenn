<?php

namespace App\Models\Drive;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A digital Drive PDF taken apart (#77, PdfExtracting): each page's own text
 * and the pictures it holds. Nothing is read by OCR: a page that is a scan is
 * said to be one and left. The pictures are files on the local disk
 * (PdfExtracting::DIR).
 *
 * @property int $id
 * @property int $drive_file_id
 * @property string $state
 * @property string|null $kind digital, mixed (some pages scans), scanned or empty
 * @property int|null $page_count
 * @property list<array{kind: string, text: string}>|null $pages each page: text, empty, scan or ocr-layer
 * @property string|null $text its digital pages' text together
 * @property list<array{page: int, width: int, height: int, ext: string}>|null $pictures
 * @property string|null $error
 * @property int|null $requested_by
 * @property Carbon|null $started_at
 * @property Carbon|null $finished_at
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 * @property-read DriveFile $file
 */
#[Fillable(['state', 'kind', 'page_count', 'pages', 'text', 'pictures', 'error', 'requested_by', 'started_at', 'finished_at'])]
class PdfExtract extends Model
{
    public const WAITING = 'waiting';

    public const WORKING = 'working';

    public const DONE = 'done';

    public const FAILED = 'failed';

    protected $table = 'drive_pdf_extracts';

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'page_count' => 'integer',
            'pages' => 'array',
            'pictures' => 'array',
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<DriveFile, $this> */
    public function file(): BelongsTo
    {
        return $this->belongsTo(DriveFile::class, 'drive_file_id');
    }

    public function going(): bool
    {
        return in_array($this->state, [self::WAITING, self::WORKING], true);
    }

    /**
     * As the Drive's dialog shows it.
     *
     * @return array<string, mixed>
     */
    public function card(): array
    {
        return [
            ...$this->only(['state', 'kind', 'page_count', 'error', 'finished_at']),
            'pages' => $this->pages ?? [],
            'pictures' => $this->pictures ?? [],
        ];
    }
}
