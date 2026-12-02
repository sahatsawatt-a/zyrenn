<?php

namespace App\Models\Graphic;

use App\Models\Concerns\BelongsToOwner;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/**
 * A space's brand kit: the colours, fonts and logos its graphics are made
 * in, one for each user's own space and each project.
 *
 * @property int $id
 * @property array{colours: list<string>, fonts: list<string>, logos: list<array{src: string, name: string}>} $content
 */
#[Fillable(['content'])]
class BrandKit extends Model
{
    use BelongsToOwner;

    /** What a space has before its kit is set. */
    public const EMPTY = ['colours' => [], 'fonts' => [], 'logos' => []];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['content' => 'array'];
    }
}
