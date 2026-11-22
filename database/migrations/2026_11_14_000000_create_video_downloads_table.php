<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A video downloaded from a link in the Lab's Videos tab (#185), into its person's Drive: what it
        // is, how far it has got, and the Drive file it became. One's own, not a project's.
        Schema::create('video_downloads', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->text('url');
            // best, a height (1080, 720, ...) or audio
            $table->string('quality', 8);
            $table->string('title')->nullable();
            $table->string('uploader')->nullable();
            $table->unsignedInteger('duration')->nullable();
            $table->text('picture')->nullable();
            // waiting, downloading, saving, done, failed, stopped
            $table->string('status', 16);
            $table->unsignedTinyInteger('percent')->default(0);
            // What the downloader says while it works: {stage, speed, eta}
            $table->json('progress')->nullable();
            // The downloader's own id for it (docker/video), while it is there
            $table->string('job', 40)->nullable();
            $table->foreignId('drive_file_id')->nullable()->constrained('drive_files')->nullOnDelete();
            $table->text('error')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('video_downloads');
    }
};
