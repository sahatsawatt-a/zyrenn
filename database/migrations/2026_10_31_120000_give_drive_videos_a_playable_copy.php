<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A video browsers don't all play -- an iPhone's HEVC -- keeps its own
     * bytes and is given a copy beside them that they do (PlayableCopy):
     * where the copy is, and how its making is going.
     */
    public function up(): void
    {
        Schema::table('drive_files', function (Blueprint $table) {
            $table->string('play_path')->nullable()->after('path');
            // making, ready or failed; null: none wanted
            $table->string('play_state', 16)->nullable()->after('play_path');
        });
    }

    public function down(): void
    {
        Schema::table('drive_files', function (Blueprint $table) {
            $table->dropColumn(['play_path', 'play_state']);
        });
    }
};
