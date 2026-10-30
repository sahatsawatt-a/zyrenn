<?php

namespace App\Models\Design;

use App\Models\User;
use App\Support\Design\SystemParts;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * What a part is, as an admin changed it on the Parts page: the fields of
 * its record (resources/parts/<name>/part.json) it stands in for -- its use,
 * ratings, limits, peaks, variants -- each whole, for everyone.
 *
 * @property int $id
 * @property string $part
 * @property array<string, mixed> $data
 * @property int|null $updated_by
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
class PartData extends Model
{
    // "Data" is its own plural
    protected $table = 'part_data';

    protected $fillable = ['part', 'data', 'updated_by'];

    protected function casts(): array
    {
        return ['data' => 'array'];
    }

    protected static function booted(): void
    {
        static::saved(fn () => SystemParts::forget());
        static::deleted(fn () => SystemParts::forget());
    }

    /**
     * Who changed it last.
     *
     * @return BelongsTo<User, $this>
     */
    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
