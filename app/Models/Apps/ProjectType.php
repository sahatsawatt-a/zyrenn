<?php

namespace App\Models\Apps;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * A kind of project, as an app admin keeps it: its groups -- headings, and
 * the apps under each, in order -- and the apps a new project of it starts
 * with. One row, marked `personal`, is instead the layout of a person's own
 * space. (resources/js/types/apps.ts, ProjectType)
 *
 * @property int $id
 * @property string $key
 * @property string $name
 * @property string $description
 * @property string $icon a lucide icon's name
 * @property list<array{title: string|null, apps: list<string>}> $groups
 * @property list<string> $on
 * @property int $sort_order
 * @property bool $personal
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['key', 'name', 'description', 'icon', 'groups', 'on', 'sort_order'])]
class ProjectType extends Model
{
    /** The layout of a person's own space, kept as one of these. */
    public const PERSONAL = '_personal';

    /** What a project is when nothing else is said. */
    public const GENERAL = 'general';

    protected $attributes = [
        'description' => '',
        'icon' => 'layout-grid',
        'personal' => false,
    ];

    protected function casts(): array
    {
        return [
            'groups' => 'array',
            'on' => 'array',
            'sort_order' => 'integer',
            'personal' => 'boolean',
        ];
    }

    public function getRouteKeyName(): string
    {
        return 'key';
    }

    /**
     * The project types, without the personal layout, in their order.
     *
     * @param  Builder<ProjectType>  $query
     */
    public function scopeTypes(Builder $query): void
    {
        $query->where('personal', false)->orderBy('sort_order')->orderBy('id');
    }

    /**
     * The keys of the project types there are.
     *
     * @return list<string>
     */
    public static function keys(): array
    {
        return array_values(array_map('strval', self::query()->types()->pluck('key')->all()));
    }

    /**
     * As the pages take it (ProjectType).
     *
     * @return array{key: string, name: string, description: string, icon: string, groups: list<array{title: string|null, apps: list<string>}>, on: list<string>}
     */
    public function shown(): array
    {
        return [
            'key' => $this->key,
            'name' => $this->name,
            'description' => $this->description,
            'icon' => $this->icon,
            'groups' => $this->groups,
            'on' => $this->on,
        ];
    }
}
