<?php

use App\Models\Apps\ProjectType;
use App\Support\Apps;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Project types -- a template of the apps a project shows and how its
     * sidebar groups them, kept by app admins -- started from the six the app
     * comes with, and the layout of a person's own space beside them. Each
     * project takes a type, and switches apps on or off from there; so does a
     * person, in their own space. Projects there already become General, so
     * nothing goes missing; Zyrenn's own project is Software.
     */
    public function up(): void
    {
        Schema::create('project_types', function (Blueprint $table) {
            $table->id();
            $table->string('key', 64)->unique();
            $table->string('name');
            $table->text('description');
            $table->string('icon', 64);
            $table->json('groups');
            $table->json('on');
            $table->unsignedInteger('sort_order')->default(0);
            // The one row that is the layout of a person's own space
            $table->boolean('personal')->default(false);
            $table->timestamps();
        });

        Schema::table('projects', function (Blueprint $table) {
            $table->string('type', 64)->default(ProjectType::GENERAL)->after('name');
            $table->json('apps')->nullable()->after('type');
        });

        Schema::table('users', function (Blueprint $table) {
            $table->json('apps')->nullable();
        });

        $now = now();

        foreach (Apps::templates() as $order => $type) {
            DB::table('project_types')->insert([
                ...$type,
                'groups' => json_encode($type['groups']),
                'on' => json_encode($type['on']),
                'sort_order' => $order,
                'personal' => false,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        $personal = Apps::personalTemplate();
        DB::table('project_types')->insert([
            'key' => ProjectType::PERSONAL,
            'name' => 'Personal',
            'description' => 'The apps of a person\'s own space.',
            'icon' => 'user',
            'groups' => json_encode($personal['groups']),
            'on' => json_encode($personal['on']),
            'sort_order' => 0,
            'personal' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('projects')->where('ref_id', 'iy94b8mqem')->update(['type' => 'software']);
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('apps');
        });

        Schema::table('projects', function (Blueprint $table) {
            $table->dropColumn(['type', 'apps']);
        });

        Schema::dropIfExists('project_types');
    }
};
