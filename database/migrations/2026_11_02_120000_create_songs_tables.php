<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Songs (Music): tracks of drums, instruments and recorded takes, made
     * and played in the browser, filed in folders like designs. Each is a
     * user's own or a project's, never both, and goes with its owner.
     *
     * @var list<string>
     */
    private const OWNED = ['song_folders', 'songs'];

    public function up(): void
    {
        Schema::create('song_folders', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $this->owner($table);
            $table->foreignId('parent_id')->nullable()->constrained('song_folders')->cascadeOnDelete();
            $table->string('name');
            $table->timestamps();

            $table->index(['user_id', 'parent_id']);
            $table->index(['project_id', 'parent_id']);
        });

        Schema::create('songs', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $this->owner($table);
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('folder_id')->nullable()->constrained('song_folders')->nullOnDelete();
            $table->string('title')->default('');
            // Its tempo, bars and tracks, each with its notes or takes (SongContent)
            $table->jsonb('content');
            $table->unsignedInteger('revision')->default(0);
            $table->timestamps();

            $table->index(['user_id', 'folder_id']);
            $table->index(['project_id', 'folder_id']);
            $table->index(['user_id', 'updated_at']);
            $table->index(['project_id', 'updated_at']);
        });

        // SQLite can't add a check to a table that already exists
        if (DB::getDriverName() === 'pgsql') {
            foreach (self::OWNED as $name) {
                DB::statement("alter table {$name} add constraint {$name}_one_owner check ((user_id is null) <> (project_id is null))");
            }
        }

        // In every kept layout -- its Work group, else the last -- on in
        // one's own space and in General, placed but off in the other types
        foreach (DB::table('project_types')->get() as $type) {
            $groups = json_decode((string) $type->groups, true) ?: [];
            $on = json_decode((string) $type->on, true) ?: [];

            if (in_array('music', array_merge(...array_map(fn ($group) => (array) ($group['apps'] ?? []), $groups ?: [[]])), true)) {
                continue;
            }

            $at = array_search('work', array_map(fn ($group) => mb_strtolower((string) ($group['title'] ?? '')), $groups), true);
            $at = $at === false ? array_key_last($groups) : $at;

            if ($at === null) {
                $groups[] = ['title' => 'Work', 'apps' => ['music']];
            } else {
                $groups[$at]['apps'][] = 'music';
            }

            if (in_array($type->key, ['_personal', 'general'], true)) {
                $on[] = 'music';
            }

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode(array_values(array_unique($on)))]);
        }
    }

    public function down(): void
    {
        foreach (DB::table('project_types')->get() as $type) {
            $groups = array_map(fn ($group) => [...$group, 'apps' => array_values(array_diff((array) ($group['apps'] ?? []), ['music']))], json_decode((string) $type->groups, true) ?: []);
            $on = array_values(array_diff(json_decode((string) $type->on, true) ?: [], ['music']));

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode($on)]);
        }

        Schema::dropIfExists('songs');
        Schema::dropIfExists('song_folders');
    }

    /**
     * A user's own (user_id) or a project's (project_id), and who made it.
     */
    private function owner(Blueprint $table): void
    {
        $table->foreignId('user_id')->nullable()->constrained()->cascadeOnDelete();
        $table->foreignId('project_id')->nullable()->constrained()->cascadeOnDelete();
        $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
    }
};
