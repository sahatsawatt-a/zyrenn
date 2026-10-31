<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A folder's notes in an order someone set, to read one after another
     * (#117): each note's place in its folder, 1 first. Notes never put in
     * order have none, and come after those that have.
     */
    public function up(): void
    {
        Schema::table('notes', function (Blueprint $table) {
            $table->unsignedInteger('position')->nullable();
            $table->index(['folder_id', 'position']);
        });
    }

    public function down(): void
    {
        Schema::table('notes', function (Blueprint $table) {
            $table->dropIndex(['folder_id', 'position']);
            $table->dropColumn('position');
        });
    }
};
