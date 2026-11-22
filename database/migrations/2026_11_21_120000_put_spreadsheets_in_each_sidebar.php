<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Spreadsheets (#189) placed in every kept layout just after Tables, else
     * at the end of its last group, as Apps::templates() places them in a new
     * one; on wherever Tables is on.
     */
    public function up(): void
    {
        foreach (DB::table('project_types')->get() as $type) {
            $groups = json_decode((string) $type->groups, true) ?: [];
            $on = json_decode((string) $type->on, true) ?: [];

            if (in_array('sheets', array_merge([], ...array_map(fn ($group) => (array) ($group['apps'] ?? []), $groups)), true)) {
                continue;
            }

            $placed = false;

            foreach ($groups as $i => $group) {
                $apps = array_values((array) ($group['apps'] ?? []));
                $at = array_search('tables', $apps, true);

                if ($at !== false) {
                    array_splice($apps, $at + 1, 0, ['sheets']);
                    $groups[$i]['apps'] = $apps;
                    $placed = true;

                    break;
                }
            }

            if (! $placed) {
                $last = array_key_last($groups);
                $last === null
                    ? $groups[] = ['title' => 'Work', 'apps' => ['sheets']]
                    : $groups[$last]['apps'][] = 'sheets';
            }

            if (in_array('tables', $on, true)) {
                $on[] = 'sheets';
            }

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode(array_values(array_unique($on)))]);
        }
    }

    public function down(): void
    {
        foreach (DB::table('project_types')->get() as $type) {
            $groups = array_map(fn ($group) => [...$group, 'apps' => array_values(array_diff((array) ($group['apps'] ?? []), ['sheets']))], json_decode((string) $type->groups, true) ?: []);
            $on = array_values(array_diff(json_decode((string) $type->on, true) ?: [], ['sheets']));

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode($on)]);
        }
    }
};
