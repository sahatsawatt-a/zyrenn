<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // The Lab (#79) placed in every kept layout -- in its Automate group,
        // else the last -- as Apps::templates() places it in a new one; on in
        // one's own space and General, off (but placed) in the other types
        foreach (DB::table('project_types')->get() as $type) {
            $groups = json_decode((string) $type->groups, true) ?: [];
            $on = json_decode((string) $type->on, true) ?: [];

            if (in_array('lab', array_merge(...array_map(fn ($group) => (array) ($group['apps'] ?? []), $groups ?: [[]])), true)) {
                continue;
            }

            $at = array_search('automate', array_map(fn ($group) => mb_strtolower((string) ($group['title'] ?? '')), $groups), true);
            $at = $at === false ? array_key_last($groups) : $at;

            if ($at === null) {
                $groups[] = ['title' => 'Automate', 'apps' => ['lab']];
            } else {
                $groups[$at]['apps'][] = 'lab';
            }

            if (in_array($type->key, ['_personal', 'general'], true)) {
                $on[] = 'lab';
            }

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode(array_values(array_unique($on)))]);
        }
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        foreach (DB::table('project_types')->get() as $type) {
            $groups = array_map(fn ($group) => [...$group, 'apps' => array_values(array_diff((array) ($group['apps'] ?? []), ['lab']))], json_decode((string) $type->groups, true) ?: []);
            $on = array_values(array_diff(json_decode((string) $type->on, true) ?: [], ['lab']));

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode($on)]);
        }
    }
};
