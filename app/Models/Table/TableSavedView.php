<?php

namespace App\Models\Table;

use App\Models\Concerns\HasRefId;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A named way of looking at a table, shared with everyone who may see it. What
 * it holds is in App\Support\Table\SavedViews.
 *
 * @property int $id
 * @property string $ref_id
 * @property int $table_id
 * @property string $name
 * @property array<string, mixed> $settings
 * @property bool $is_default
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name', 'settings', 'is_default'])]
class TableSavedView extends Model
{
    use HasRefId;

    protected $table = 'table_saved_views';

    /**
     * @var array<string, mixed>
     */
    protected $attributes = ['is_default' => false];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['settings' => 'array', 'is_default' => 'boolean'];
    }

    /**
     * @return BelongsTo<Table, $this>
     */
    public function table(): BelongsTo
    {
        return $this->belongsTo(Table::class, 'table_id');
    }
}
