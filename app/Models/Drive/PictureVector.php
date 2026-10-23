<?php

namespace App\Models\Drive;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * How a Drive picture looks, as the picture model sees it (App\Support\Dino):
 * a vector of unit length, kept packed as 32-bit floats in base64.
 *
 * @property int $id
 * @property int $drive_file_id
 * @property string $model
 * @property string $vector
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['drive_file_id', 'model', 'vector'])]
class PictureVector extends Model
{
    protected $table = 'drive_picture_vectors';

    /**
     * @return BelongsTo<DriveFile, $this>
     */
    public function file(): BelongsTo
    {
        return $this->belongsTo(DriveFile::class, 'drive_file_id');
    }

    /**
     * Numbers packed to keep.
     *
     * @param  list<float>  $numbers
     */
    public static function pack(array $numbers): string
    {
        return base64_encode(pack('g*', ...$numbers));
    }

    /**
     * The numbers kept.
     *
     * @return list<float>
     */
    public function numbers(): array
    {
        $bytes = base64_decode($this->vector, true);

        return $bytes === false || $bytes === '' ? [] : array_values(unpack('g*', $bytes) ?: []);
    }
}
