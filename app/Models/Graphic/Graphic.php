<?php

namespace App\Models\Graphic;

use App\Events\GraphicChanged;
use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\KeepsRevisions;
use App\Models\Concerns\RecordsEditor;
use App\Models\Concerns\TellsLists;
use App\Models\Drive\DriveFile;
use Database\Factories\Graphic\GraphicFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;

/**
 * A graphic, made in the Media app as Canva makes them: pages at a size --
 * a post, a story, a slide, a page of A4 -- each a background and layers of
 * words, shapes and pictures, the same layers the photo editor lays over a
 * photo (GraphicPages says what a page holds).
 *
 * @property int $id
 * @property string $ref_id
 * @property string $name
 * @property int $width
 * @property int $height
 * @property list<array<string, mixed>> $pages
 * @property string|null $preview Where the picture of its first page is, on the Drive's disk
 * @property int $revision
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name', 'width', 'height', 'pages'])]
class Graphic extends Model
{
    /** What its lists show of it: other saves, made while it is edited, aren't told. */
    public const LISTED_BY = ['name', 'preview', 'width', 'height'];

    /** @use HasFactory<GraphicFactory> */
    use BelongsToOwner, HasFactory, HasRefId, KeepsRevisions, RecordsEditor, TellsLists;

    /**
     * @var array<string, mixed>
     */
    protected $attributes = [
        'name' => '',
        'revision' => 0,
    ];

    public static function booted(): void
    {
        static::deleted(function (self $graphic) {
            if ($graphic->preview !== null) {
                Storage::disk(DriveFile::DISK)->delete($graphic->preview);
            }
        });
    }

    protected function revisedBy(): array
    {
        return ['name', 'pages', 'width', 'height'];
    }

    protected function changed(string $what): GraphicChanged
    {
        return new GraphicChanged($this, $what);
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'pages' => 'array',
            'width' => 'integer',
            'height' => 'integer',
            'revision' => 'integer',
        ];
    }

    /**
     * Keeps a JPEG of its first page, for its list -- whose picture of it
     * being new is a change the list is told of. Saves it.
     */
    public function keepPreview(string $jpeg): void
    {
        $path = $this->preview ?? $this->owner()->driveDirectory().'/graphics/'.$this->ref_id.'.jpg';
        Storage::disk(DriveFile::DISK)->put($path, $jpeg);
        $this->preview = $path;
        $this->touch();
    }

    /**
     * As its list shows it.
     *
     * @return array<string, mixed>
     */
    public function card(): array
    {
        return [
            ...$this->only(['ref_id', 'name', 'width', 'height', 'revision', 'updated_at']),
            'pages' => count($this->pages),
            'preview' => $this->preview !== null
                ? route('graphics.preview', ['graphic' => $this, 'v' => $this->updated_at?->getTimestamp()])
                : null,
        ];
    }
}
