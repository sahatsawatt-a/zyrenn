<?php

namespace App\Models\Music;

use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * A way to strum, pick or play a bass, saved by name: a person's own, or a
 * project's for everyone in it (App\Support\Music\Strums plays it).
 *
 * @property int $id
 * @property string $ref_id
 * @property string $kind strum, pick or bass
 * @property string $name
 * @property string $text
 * @property array{speed?: float, strings?: string, ring?: string, intensity?: float} $options
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['kind', 'name', 'text', 'options'])]
class SongPattern extends Model
{
    use BelongsToOwner, HasRefId;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['options' => 'array'];
    }

    /**
     * As the page and Strums read a pattern.
     *
     * @return array<string, mixed>
     */
    public function card(): array
    {
        return [
            'ref_id' => $this->ref_id,
            'kind' => $this->kind,
            'name' => $this->name,
            'text' => $this->text,
            ...$this->options,
        ];
    }
}
