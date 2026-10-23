<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A CAD board's own settings (#97): the sheet its parts are cut from --
     * size and thickness in millimetres, what it is -- and the beam's kerf.
     * Only boards of kind "cad" have them.
     */
    public function up(): void
    {
        Schema::table('boards', function (Blueprint $table) {
            $table->json('cad')->nullable()->after('prototype');
        });
    }

    public function down(): void
    {
        Schema::table('boards', function (Blueprint $table) {
            $table->dropColumn('cad');
        });
    }
};
