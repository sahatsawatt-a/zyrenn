<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A digital Drive PDF taken apart (#77): each page's own text -- no OCR, a scanned page is said to be one
        // and left -- and the pictures it holds (those as files on the local disk, drive-pdf/<file ref>/).
        // One to a file, made when it comes into the Drive and again on asking.
        Schema::create('drive_pdf_extracts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('drive_file_id')->unique()->constrained('drive_files')->cascadeOnDelete();
            // waiting, working, done, failed
            $table->string('state', 16);
            // What the PDF turned out to be: digital, mixed (some pages scans), scanned, or empty
            $table->string('kind', 16)->nullable();
            $table->unsignedInteger('page_count')->nullable();
            // Each page: [{kind: text|empty|scan|ocr-layer, text}]
            $table->json('pages')->nullable();
            // Its digital pages' text together, for search and knowledge bases
            $table->longText('text')->nullable();
            // The pictures it holds: [{page, width, height, ext}]
            $table->json('pictures')->nullable();
            $table->text('error')->nullable();
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('finished_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('drive_pdf_extracts');
    }
};
