<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // A recording's words as someone put them right: its ground truth,
        // kept apart from what speech-to-text heard -- who, when, and whether
        // they went over all of it
        Schema::table('drive_transcripts', function (Blueprint $table) {
            $table->longText('truth')->nullable()->after('text');
            $table->timestamp('truth_at')->nullable()->after('finished_at');
            $table->foreignId('truth_by')->nullable()->after('truth_at')->constrained('users')->nullOnDelete();
            $table->timestamp('truth_checked_at')->nullable()->after('truth_by');
        });

        // Each time speech-to-text made a recording out: what it heard, by
        // which model, never changed after -- and how far it is from the
        // ground truth, once there is one
        Schema::create('drive_transcript_runs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('drive_file_id')->constrained('drive_files')->cascadeOnDelete();
            $table->string('model', 120)->nullable();
            $table->string('language', 16)->nullable();
            $table->string('backend', 16)->nullable();
            $table->unsignedInteger('duration_ms')->nullable();
            // As the transcript writes it: "[00:01:05] the words", a piece a line
            $table->longText('text')->nullable();
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('finished_at')->nullable();
            // Against the ground truth as it was when measured (TranscriptMeasure)
            $table->json('measure')->nullable();
            $table->longText('diff')->nullable();
            $table->timestamp('measured_at')->nullable();
            $table->timestamps();

            $table->index(['drive_file_id', 'finished_at']);
        });

        // What is already transcribed: its words are what was heard, its first run
        DB::table('drive_transcripts')->where('state', 'done')->whereNotNull('text')->orderBy('id')
            ->each(fn (object $transcript) => DB::table('drive_transcript_runs')->insert([
                'drive_file_id' => $transcript->drive_file_id,
                'language' => $transcript->language,
                'duration_ms' => $transcript->duration_ms,
                'text' => $transcript->text,
                'requested_by' => $transcript->requested_by,
                'finished_at' => $transcript->finished_at,
                'created_at' => $transcript->finished_at ?? now(),
                'updated_at' => now(),
            ]));
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('drive_transcript_runs');

        Schema::table('drive_transcripts', function (Blueprint $table) {
            $table->dropConstrainedForeignId('truth_by');
            $table->dropColumn(['truth', 'truth_at', 'truth_checked_at']);
        });
    }
};
