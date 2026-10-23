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
        // What a Drive recording says, as speech-to-text (docker/whisper) made
        // it out (#76): one per file, kept while it works -- how far it has
        // got and the words so far -- and once it is done or could not be
        Schema::create('drive_transcripts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('drive_file_id')->unique()->constrained('drive_files')->cascadeOnDelete();
            // waiting, working, done, failed
            $table->string('state', 12);
            $table->unsignedTinyInteger('progress')->default(0);
            $table->string('language', 16)->nullable();
            $table->unsignedInteger('duration_ms')->nullable();
            // A line a piece of words, each after where it starts: "[00:01:05] the words"
            $table->longText('text')->nullable();
            $table->text('error')->nullable();
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('finished_at')->nullable();
            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('drive_transcripts');
    }
};
