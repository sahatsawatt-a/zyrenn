<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // Each person's best at each quiz in a note (a ```quiz block), kept
        // on the server so it follows them from device to device -- and can
        // say, later, how far through a course they are
        Schema::create('quiz_scores', function (Blueprint $table) {
            $table->id();
            $table->foreignId('note_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // Which of the note's quizzes: by its title
            $table->string('quiz');
            $table->unsignedSmallInteger('best');
            $table->unsignedSmallInteger('total');
            $table->boolean('passed')->default(false);
            $table->timestamps();

            $table->unique(['note_id', 'user_id', 'quiz']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('quiz_scores');
    }
};
