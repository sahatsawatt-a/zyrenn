<?php

namespace App\Models\Design;

use App\Events\DesignChanged;
use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\KeepsRevisions;
use App\Models\Concerns\RecordsEditor;
use App\Models\Concerns\TellsLists;
use App\Support\Design\DesignText;
use App\Support\Design\SystemParts;
use Database\Factories\Design\DesignFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A 3D design: sizes, then one named part to a line, each added to what is
 * above it or cut from it as a hole (DesignText reads it; the page builds
 * the shapes). Filed in folders like a trip, and exported for printing.
 *
 * @property int $id
 * @property string $ref_id
 * @property int|null $folder_id
 * @property string $title
 * @property string $source
 * @property string|null $preview
 * @property int $revision
 * @property string|null $system_name the system's own design it stands in for, "system:aa_cell" or "model:bb_resistor" (SystemParts)
 * @property array<string, mixed>|null $program its robot's program as blocks and the Uno pins its sketch drives (#153)
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['title', 'source'])]
class Design extends Model
{
    /** What its lists show of it: other saves, made while it is edited, aren't told. */
    public const LISTED_BY = ['title', 'folder_id', 'preview'];

    /** What a new design starts as: a box to change. */
    public const STARTER = "// Sizes first: a range gives a slider\nlet width = 60 from 20 to 200\nlet depth = 40 from 20 to 200\nlet height = 25 from 5 to 100\n\n// Then one part to a line; a hole cuts the parts above it\nbody: box width, depth, height round 3\n";

    /** @use HasFactory<DesignFactory> */
    use BelongsToOwner, HasFactory, HasRefId, KeepsRevisions, RecordsEditor, TellsLists;

    /**
     * Mirror the column defaults so new instances match what the database stores.
     *
     * @var array<string, mixed>
     */
    protected $attributes = [
        'title' => '',
        'source' => '',
        'revision' => 0,
    ];

    protected static function booted(): void
    {
        // One of the system's own, changed: every page draws it anew
        static::saved(fn (Design $design) => $design->system_name !== null && SystemParts::forget());
        static::deleted(fn (Design $design) => $design->system_name !== null && SystemParts::forget());
    }

    protected function revisedBy(): array
    {
        return ['title', 'source', 'folder_id'];
    }

    protected function changed(string $what): DesignChanged
    {
        return new DesignChanged($this, $what);
    }

    /**
     * How many parts it has, for the list.
     */
    public function partCount(): int
    {
        return count(DesignText::read($this->source)['parts']);
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'revision' => 'integer',
            'program' => 'array',
        ];
    }

    /**
     * How many blocks a robot's program has, its shadows not counted (#153).
     *
     * @param  array<string, mixed>|null  $program
     */
    public static function blockCount(?array $program): int
    {
        $count = function (mixed $block) use (&$count): int {
            if (! is_array($block)) {
                return 0;
            }

            $inputs = is_array($block['inputs'] ?? null) ? $block['inputs'] : [];

            return 1 + array_sum(array_map(fn ($input) => $count(is_array($input) ? ($input['block'] ?? null) : null), $inputs))
                + $count($block['next']['block'] ?? null);
        };

        $blocks = $program['blocks']['blocks']['blocks'] ?? [];

        return is_array($blocks) ? array_sum(array_map($count, $blocks)) : 0;
    }

    /**
     * Get the folder the design is filed in, if any.
     *
     * @return BelongsTo<DesignFolder, $this>
     */
    public function folder(): BelongsTo
    {
        return $this->belongsTo(DesignFolder::class, 'folder_id');
    }
}
