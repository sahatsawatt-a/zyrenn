<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Graphics (the Media app's designs, made as Canva makes them): pages of
     * layers at a size, a post or a story or a page of A4; and each owner's
     * brand kit, its colours, fonts and logos. Each is a user's own or a
     * project's, never both, and goes with its owner.
     *
     * @var list<string>
     */
    private const OWNED = ['graphics', 'brand_kits'];

    public function up(): void
    {
        Schema::create('graphics', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $this->owner($table);
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('name')->default('');
            $table->unsignedInteger('width');
            $table->unsignedInteger('height');
            // Its pages, each a background and layers (GraphicPages)
            $table->jsonb('pages');
            // A small picture of its first page, for its list
            $table->string('preview')->nullable();
            $table->unsignedInteger('revision')->default(0);
            $table->timestamps();

            $table->index(['user_id', 'updated_at']);
            $table->index(['project_id', 'updated_at']);
        });

        Schema::create('brand_kits', function (Blueprint $table) {
            $table->id();
            $this->owner($table);
            // Its colours, fonts and logos (BrandKit)
            $table->jsonb('content');
            $table->timestamps();

            $table->unique('user_id');
            $table->unique('project_id');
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
        Schema::dropIfExists('brand_kits');
        Schema::dropIfExists('graphics');
    }

    private function owner(Blueprint $table): void
    {
        $table->foreignId('user_id')->nullable()->constrained()->cascadeOnDelete();
        $table->foreignId('project_id')->nullable()->constrained()->cascadeOnDelete();
        $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
    }
};
