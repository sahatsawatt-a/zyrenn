<?php

namespace App\Models\Map;

use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\RecordsEditor;
use App\Models\Concerns\TellsLists;
use Database\Factories\Map\PlaceFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A saved place: where it is, what it's called, a note, and what Google says
 * of it once looked up. It belongs to whoever its list belongs to.
 *
 * @property int $id
 * @property string $ref_id
 * @property int $list_id
 * @property string $name
 * @property string $address
 * @property string $kind
 * @property string|null $note
 * @property float $lat
 * @property float $lng
 * @property array<string, mixed>|null $details
 * @property string|null $photo
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name', 'address', 'kind', 'note', 'lat', 'lng', 'details', 'photo'])]
class Place extends Model
{
    /** @use HasFactory<PlaceFactory> */
    use BelongsToOwner, HasFactory, HasRefId, RecordsEditor, TellsLists;

    /**
     * Mirror the column defaults so new instances match what the database stores.
     *
     * @var array<string, mixed>
     */
    protected $attributes = [
        'address' => '',
        'kind' => '',
    ];

    /**
     * A photo of its own, as the map draws it for everyone who opens it: a
     * picture in the Drive ("/drive/files/<ref_id>") or an https link.
     */
    public const PHOTO = '#^(/drive/files/[A-Za-z0-9]+|https://\S+)$#';

    /** What is said when a photo is neither. */
    public const PHOTO_MESSAGE = 'A photo is a picture in the Drive, as "/drive/files/<ref_id>", or an https link.';

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'lat' => 'float',
            'lng' => 'float',
            'details' => 'array',
        ];
    }

    /**
     * The list it is saved in.
     *
     * @return BelongsTo<PlaceList, $this>
     */
    public function list(): BelongsTo
    {
        return $this->belongsTo(PlaceList::class, 'list_id');
    }

    /**
     * The place as the map page reads it.
     *
     * @return array<string, mixed>
     */
    public function toMap(): array
    {
        return [
            'ref_id' => $this->ref_id,
            'list' => $this->list?->ref_id,
            'name' => $this->name,
            'address' => $this->address,
            'kind' => $this->kind,
            'note' => (string) $this->note,
            'lat' => $this->lat,
            'lng' => $this->lng,
            'details' => $this->details,
            'photo' => $this->photo,
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
