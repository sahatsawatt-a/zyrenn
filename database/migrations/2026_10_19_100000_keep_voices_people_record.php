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
        // A voice of one's own (#87): someone records sentences, each is checked, and text-to-speech
        // (docker/tts) learns the voice from the ones kept, a night at a time. One's own, not a project's.
        Schema::create('voices', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name', 80);
            // The voice as text-to-speech keeps it (its id there), once a first recording is kept
            $table->string('tts_voice', 16)->nullable();
            // When it may learn, each night: "22:00" to "07:00" (the person's time zone, as the app's)
            $table->string('train_from', 5)->nullable();
            $table->string('train_to', 5)->nullable();
            $table->boolean('nightly')->default(false);
            // The saved point it speaks with, chosen by listening; null: the copy of its first recording
            $table->unsignedInteger('picked')->nullable();
            // What text-to-speech last said of its learning: {state, update, saved, until, error}
            $table->json('progress')->nullable();
            $table->timestamps();
        });

        // Each sentence recorded: the recording (in the person's Drive), and how it was checked
        Schema::create('voice_takes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('voice_id')->constrained()->cascadeOnDelete();
            // The sentence's number in resources/js/lib/voice-sentences.json
            $table->unsignedSmallInteger('n');
            $table->string('lang', 8);
            $table->text('text');
            $table->foreignId('drive_file_id')->nullable()->constrained('drive_files')->nullOnDelete();
            // checking, kept, again (it should be said again), failed
            $table->string('state', 12);
            $table->float('seconds')->nullable();
            // What speech-to-text heard, and how far it is from the sentence (characters wrong)
            $table->text('heard')->nullable();
            $table->float('cer')->nullable();
            // What is wrong with it, in words: ["too quiet", "clipped", ...]
            $table->json('problems')->nullable();
            $table->boolean('learnt_from')->default(false);
            $table->timestamps();
            $table->unique(['voice_id', 'n']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('voice_takes');
        Schema::dropIfExists('voices');
    }
};
