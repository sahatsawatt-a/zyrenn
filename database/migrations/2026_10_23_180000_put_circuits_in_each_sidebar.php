<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Circuits (#105) placed in every kept layout -- in its Design group, else
     * its Work group, else the last -- as Apps::templates() places it in a new
     * one; on in one's own space, General and Hardware / IoT, off (but placed)
     * in the other types.
     */
    public function up(): void
    {
        foreach (DB::table('project_types')->get() as $type) {
            $groups = json_decode((string) $type->groups, true) ?: [];
            $on = json_decode((string) $type->on, true) ?: [];

            if (in_array('circuits', array_merge(...array_map(fn ($group) => (array) ($group['apps'] ?? []), $groups ?: [[]])), true)) {
                continue;
            }

            $titles = array_map(fn ($group) => mb_strtolower((string) ($group['title'] ?? '')), $groups);
            $at = array_search('design', $titles, true);
            $at = $at === false ? array_search('work', $titles, true) : $at;
            $at = $at === false ? array_key_last($groups) : $at;

            if ($at === null) {
                $groups[] = ['title' => 'Work', 'apps' => ['circuits']];
            } else {
                $groups[$at]['apps'][] = 'circuits';
            }

            if (in_array($type->key, ['_personal', 'general', 'hardware'], true)) {
                $on[] = 'circuits';
            }

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode(array_values(array_unique($on)))]);
        }
    }

    public function down(): void
    {
        foreach (DB::table('project_types')->get() as $type) {
            $groups = array_map(fn ($group) => [...$group, 'apps' => array_values(array_diff((array) ($group['apps'] ?? []), ['circuits']))], json_decode((string) $type->groups, true) ?: []);
            $on = array_values(array_diff(json_decode((string) $type->on, true) ?: [], ['circuits']));

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode($on)]);
        }
    }
};
