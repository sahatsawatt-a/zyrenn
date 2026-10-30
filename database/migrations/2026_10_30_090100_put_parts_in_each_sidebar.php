<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Parts -- every electronic part, what it is and is rated for, drawn and
     * in 3D -- placed in every kept layout just after Circuits, else at the
     * end of its last group, as Apps::templates() places it in a new one; on
     * wherever Circuits is.
     */
    public function up(): void
    {
        foreach (DB::table('project_types')->get() as $type) {
            $groups = json_decode((string) $type->groups, true) ?: [];
            $on = json_decode((string) $type->on, true) ?: [];

            if (in_array('parts', array_merge([], ...array_map(fn ($group) => (array) ($group['apps'] ?? []), $groups)), true)) {
                continue;
            }

            $placed = false;

            foreach ($groups as $i => $group) {
                $apps = array_values((array) ($group['apps'] ?? []));
                $at = array_search('circuits', $apps, true);

                if ($at !== false) {
                    array_splice($apps, $at + 1, 0, ['parts']);
                    $groups[$i]['apps'] = $apps;
                    $placed = true;

                    break;
                }
            }

            if (! $placed) {
                $last = array_key_last($groups);
                $last === null
                    ? $groups[] = ['title' => 'Work', 'apps' => ['parts']]
                    : $groups[$last]['apps'][] = 'parts';
            }

            if (in_array('circuits', $on, true)) {
                $on[] = 'parts';
            }

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode(array_values(array_unique($on)))]);
        }
    }

    public function down(): void
    {
        foreach (DB::table('project_types')->get() as $type) {
            $groups = array_map(fn ($group) => [...$group, 'apps' => array_values(array_diff((array) ($group['apps'] ?? []), ['parts']))], json_decode((string) $type->groups, true) ?: []);
            $on = array_values(array_diff(json_decode((string) $type->on, true) ?: [], ['parts']));

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode($on)]);
        }
    }
};
