<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * The content planner (#198) placed in every kept layout just after the
     * inbox, else at the end of its first group, as Apps::templates() places
     * it in a new one; on wherever the inbox is on. Never in the personal
     * layout: the planner belongs to projects only.
     */
    public function up(): void
    {
        foreach (DB::table('project_types')->where('personal', false)->get() as $type) {
            $groups = json_decode((string) $type->groups, true) ?: [];
            $on = json_decode((string) $type->on, true) ?: [];

            if (in_array('planner', array_merge([], ...array_map(fn ($group) => (array) ($group['apps'] ?? []), $groups)), true)) {
                continue;
            }

            $placed = false;

            foreach ($groups as $i => $group) {
                $apps = array_values((array) ($group['apps'] ?? []));
                $at = array_search('inbox', $apps, true);

                if ($at !== false) {
                    array_splice($apps, $at + 1, 0, ['planner']);
                    $groups[$i]['apps'] = $apps;
                    $placed = true;

                    break;
                }
            }

            if (! $placed) {
                $first = array_key_first($groups);
                $first === null
                    ? $groups[] = ['title' => 'Talk', 'apps' => ['planner']]
                    : $groups[$first]['apps'][] = 'planner';
            }

            if (in_array('inbox', $on, true)) {
                $on[] = 'planner';
            }

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode(array_values(array_unique($on)))]);
        }
    }

    public function down(): void
    {
        foreach (DB::table('project_types')->get() as $type) {
            $groups = array_map(fn ($group) => [...$group, 'apps' => array_values(array_diff((array) ($group['apps'] ?? []), ['planner']))], json_decode((string) $type->groups, true) ?: []);
            $on = array_values(array_diff(json_decode((string) $type->on, true) ?: [], ['planner']));

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode($on)]);
        }
    }
};
