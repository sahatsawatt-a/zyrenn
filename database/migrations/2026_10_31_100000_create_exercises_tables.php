<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Exercises: questions to answer, checked on the server, kept apart from
     * notes and shown in one when wanted. Each is a user's own or a
     * project's, never both, filed in folders like designs; each try at one
     * is an attempt, kept for whoever made it.
     *
     * @var list<string>
     */
    private const OWNED = ['exercise_folders', 'exercises'];

    public function up(): void
    {
        Schema::create('exercise_folders', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $this->owner($table);
            $table->foreignId('parent_id')->nullable()->constrained('exercise_folders')->cascadeOnDelete();
            $table->string('name');
            $table->timestamps();

            $table->index(['user_id', 'parent_id']);
            $table->index(['project_id', 'parent_id']);
        });

        Schema::create('exercises', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $this->owner($table);
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('folder_id')->nullable()->constrained('exercise_folders')->nullOnDelete();
            $table->string('title')->default('');
            // Said before the first question, as Markdown
            $table->text('intro')->default('');
            // The questions in order, each with its right answer (Support\Exercise\Questions)
            $table->jsonb('questions')->default('[]');
            // Pass mark, attempts allowed, when answers are shown, shuffling
            $table->jsonb('settings')->default('{}');
            $table->unsignedInteger('revision')->default(0);
            $table->timestamps();

            $table->index(['user_id', 'folder_id']);
            $table->index(['project_id', 'folder_id']);
            $table->index(['user_id', 'updated_at']);
            $table->index(['project_id', 'updated_at']);
        });

        Schema::create('exercise_attempts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exercise_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // Answers by question id, and what each came to once checked
            $table->jsonb('answers')->default('{}');
            $table->jsonb('marks')->default('{}');
            // Shuffles the questions and options the same way each time it is opened
            $table->unsignedInteger('seed')->default(0);
            $table->unsignedInteger('score')->default(0);
            $table->unsignedInteger('total')->default(0);
            $table->unsignedTinyInteger('percent')->default(0);
            $table->boolean('passed')->default(false);
            $table->timestamp('started_at');
            $table->timestamp('finished_at')->nullable();
            $table->timestamps();

            $table->index(['exercise_id', 'user_id']);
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
        Schema::dropIfExists('exercise_attempts');
        Schema::dropIfExists('exercises');
        Schema::dropIfExists('exercise_folders');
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
