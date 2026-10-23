<?php

namespace App\Support\Table;

use App\Models\Table\Table;
use App\Models\Table\TableColumn;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * How each person last looked at each table (#82): the grid, or one of the
 * views a note shows a table through, and what it is drawn by. Each person's
 * own -- someone else's chart is not theirs to find -- and kept on the server,
 * so it is the same on their phone. The columns are named by their names.
 *
 * @phpstan-type Look array{view: string, options: array<string, string|list<string>>}
 */
final class TableLooks
{
    public const VIEWS = ['grid', 'gallery', 'board', 'calendar', 'chart', 'map'];

    /** The options naming one column each; `y` names a list of them. */
    public const USES = ['title', 'picture', 'group', 'date', 'place', 'x'];

    /**
     * How `$user` left `$table`, without any column since taken away.
     *
     * @return Look
     */
    public static function of(User $user, Table $table): array
    {
        $kept = DB::table('table_looks')->where('user_id', $user->id)->where('table_id', $table->id)->first();
        $options = is_string($kept?->options) ? json_decode($kept->options, true) : null;
        $names = $table->columns->map(fn (TableColumn $column) => $column->name)->all();
        $here = fn (mixed $name) => is_string($name) && in_array($name, $names, true);
        $out = [];

        foreach (is_array($options) ? $options : [] as $key => $value) {
            if (in_array($key, self::USES, true) && $here($value)) {
                $out[$key] = $value;
            } elseif ($key === 'y' && is_array($value)) {
                $out['y'] = array_values(array_filter($value, $here));
            } elseif (in_array($key, ['chart', 'sum'], true) && is_string($value)) {
                $out[$key] = $value;
            }
        }

        return [
            'view' => in_array($kept?->view, self::VIEWS, true) ? $kept->view : 'grid',
            'options' => $out,
        ];
    }

    /**
     * Keeps how `$user` looks at `$table` now.
     *
     * @param  array<string, string|list<string>>  $options
     */
    public static function keep(User $user, Table $table, string $view, array $options): void
    {
        $now = now();

        DB::table('table_looks')->upsert(
            [[
                'user_id' => $user->id,
                'table_id' => $table->id,
                'view' => $view,
                'options' => json_encode((object) $options),
                'created_at' => $now,
                'updated_at' => $now,
            ]],
            ['user_id', 'table_id'],
            ['view', 'options', 'updated_at'],
        );
    }
}
