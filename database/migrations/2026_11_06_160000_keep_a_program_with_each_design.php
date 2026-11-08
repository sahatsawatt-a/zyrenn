<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A robot's program as blocks (#153), kept with its design: the blocks as
     * the editor saves them, and the Uno pins its sketch drives. None until
     * someone makes one on the design's Robot view.
     */
    public function up(): void
    {
        Schema::table('designs', function (Blueprint $table) {
            $table->jsonb('program')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('designs', function (Blueprint $table) {
            $table->dropColumn('program');
        });
    }
};
