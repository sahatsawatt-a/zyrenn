<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * The downloader leaves the Lab for its own app (#199): its downloads
     * are `downloads` now, and one may be a post's photos (quality "post"),
     * kept in a folder of their own, or a video with its cover picture. The
     * app is placed just after the Lab in every kept layout, else at the end
     * of its last group, and on wherever the Lab is on.
     */
    public function up(): void
    {
        Schema::rename('video_downloads', 'downloads');

        Schema::table('downloads', function (Blueprint $table) {
            // The video's cover picture kept beside it
            $table->boolean('cover')->default(false);
            // Where its files went: Downloads, or a post's own folder in it
            $table->foreignId('drive_folder_id')->nullable()->constrained('drive_folders')->nullOnDelete();
            // How many files it made, and how big they are together
            $table->unsignedSmallInteger('file_count')->default(0);
            $table->unsignedBigInteger('bytes')->nullable();
        });

        DB::table('downloads')->whereNotNull('drive_file_id')->update(['file_count' => 1]);

        foreach (DB::table('project_types')->get() as $type) {
            $groups = json_decode((string) $type->groups, true) ?: [];
            $on = json_decode((string) $type->on, true) ?: [];

            if (in_array('downloads', array_merge([], ...array_map(fn ($group) => (array) ($group['apps'] ?? []), $groups)), true)) {
                continue;
            }

            $placed = false;

            foreach ($groups as $i => $group) {
                $apps = array_values((array) ($group['apps'] ?? []));
                $at = array_search('lab', $apps, true);

                if ($at !== false) {
                    array_splice($apps, $at + 1, 0, ['downloads']);
                    $groups[$i]['apps'] = $apps;
                    $placed = true;

                    break;
                }
            }

            if (! $placed) {
                $last = array_key_last($groups);
                $last === null
                    ? $groups[] = ['title' => 'Automate', 'apps' => ['downloads']]
                    : $groups[$last]['apps'][] = 'downloads';
            }

            if (in_array('lab', $on, true)) {
                $on[] = 'downloads';
            }

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode(array_values(array_unique($on)))]);
        }
    }

    public function down(): void
    {
        foreach (DB::table('project_types')->get() as $type) {
            $groups = array_map(fn ($group) => [...$group, 'apps' => array_values(array_diff((array) ($group['apps'] ?? []), ['downloads']))], json_decode((string) $type->groups, true) ?: []);
            $on = array_values(array_diff(json_decode((string) $type->on, true) ?: [], ['downloads']));

            DB::table('project_types')->where('id', $type->id)->update(['groups' => json_encode($groups), 'on' => json_encode($on)]);
        }

        Schema::table('downloads', function (Blueprint $table) {
            $table->dropConstrainedForeignId('drive_folder_id');
            $table->dropColumn(['cover', 'file_count', 'bytes']);
        });

        Schema::rename('downloads', 'video_downloads');
    }
};
