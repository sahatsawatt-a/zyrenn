<?php

namespace App\Models\Board;

use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * A shape of one's own, made on a board -- a vector drawing, a group of
 * shapes and words -- to put on any board, as one group: a person's own, or
 * a project's for all its members. A copy of the items it was made of, set
 * at the top left of its own box (BoardShapes), so changing it later never
 * changes a board it is already on.
 *
 * Of kind "room", it is a floor plan's room type (#187, RoomTypes): a room
 * to put on any plan, whose rooms put down may follow it -- put down again
 * from each new revision.
 *
 * @property int $id
 * @property string $ref_id
 * @property string $kind "shape" or "room"
 * @property string $name
 * @property list<array<string, mixed>> $items
 * @property float $width
 * @property float $height
 * @property int $revision
 * @property string|null $preview a small PNG of it, as a data URL
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['kind', 'name', 'items', 'width', 'height', 'revision', 'preview'])]
class BoardShape extends Model
{
    use BelongsToOwner, HasRefId;

    public const SHAPE = 'shape';

    public const ROOM = 'room';

    /** @var array<string, mixed> */
    protected $attributes = ['kind' => self::SHAPE, 'revision' => 1];

    protected function casts(): array
    {
        return ['items' => 'array', 'revision' => 'integer', 'width' => 'float', 'height' => 'float'];
    }
}
