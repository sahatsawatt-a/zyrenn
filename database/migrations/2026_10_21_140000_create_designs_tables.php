<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Designs: 3D parts made from a few lines of text (sizes, then one part to
     * a line), filed in folders like trips. Each is a user's own or a
     * project's, never both, and goes with its owner.
     *
     * @var list<string>
     */
    private const OWNED = ['design_folders', 'designs'];

    public function up(): void
    {
        Schema::create('design_folders', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $this->owner($table);
            $table->foreignId('parent_id')->nullable()->constrained('design_folders')->cascadeOnDelete();
            $table->string('name');
            $table->timestamps();

            $table->index(['user_id', 'parent_id']);
            $table->index(['project_id', 'parent_id']);
        });

        Schema::create('designs', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $this->owner($table);
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('folder_id')->nullable()->constrained('design_folders')->nullOnDelete();
            $table->string('title')->default('');
            // The design as it is written; the page builds the shapes from it
            $table->text('source');
            // A picture of it as last built, for its card in the list (a PNG data URL)
            $table->text('preview')->nullable();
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
    }

    public function down(): void
    {
        Schema::dropIfExists('designs');
        Schema::dropIfExists('design_folders');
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
