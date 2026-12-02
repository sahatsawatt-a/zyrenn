<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A saved place can have videos too, in order, shown after its photos:
     * each a video in the Drive, a link to a video file, or a YouTube link.
     */
    public function up(): void
    {
        Schema::table('places', function (Blueprint $table) {
            $table->json('videos')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('places', function (Blueprint $table) {
            $table->dropColumn('videos');
        });
    }
};
