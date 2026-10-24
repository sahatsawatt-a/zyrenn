<?php

namespace App\Models\Design;

use App\Models\User;
use App\Support\Design\SystemParts;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A breadboard part's drawing as an admin changed it: its SVG, in place of
 * the one kept with the code (features/circuits/parts.ts), for everyone.
 * Words in it such as {{colour}} or {{band_1}} are filled from the part's
 * value where it is drawn.
 *
 * @property int $id
 * @property string $symbol
 * @property string $svg
 * @property int|null $updated_by
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
class PartArt extends Model
{
    // "Art" has no plural to the inflector
    protected $table = 'part_arts';

    protected $fillable = ['symbol', 'svg', 'updated_by'];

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
