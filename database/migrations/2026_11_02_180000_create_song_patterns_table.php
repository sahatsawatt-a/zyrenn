<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Ways to strum, pick or play a bass, saved by name (App\Support\Music\
     * Strums reads them): a person's own, or a project's for all in it.
     */
    public function up(): void
    {
        Schema::create('song_patterns', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $table->foreignId('user_id')->nullable()->constrained()->cascadeOnDelete();
            $table->foreignId('project_id')->nullable()->constrained()->cascadeOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('kind', 8);
            $table->string('name', 60);
            $table->string('text', 200);
            // speed, strings, ring, intensity
            $table->json('options');
            $table->timestamps();

            $table->index(['user_id', 'kind']);
            $table->index(['project_id', 'kind']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('alter table song_patterns add constraint song_patterns_one_owner check ((user_id is null) <> (project_id is null))');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('song_patterns');
    }
};
