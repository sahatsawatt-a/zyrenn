<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A floor plan's own settings (#140): its storeys -- each at its elevation,
     * so tall -- how thick new walls are, the roof over it, which way north is
     * and where it stands, for the sun. Only boards of kind "floor_plan" have
     * them; its walls, doors, rooms and furniture are its items.
     */
    public function up(): void
    {
        Schema::table('boards', function (Blueprint $table) {
            $table->json('plan')->nullable()->after('cad');
        });
    }

    public function down(): void
    {
        Schema::table('boards', function (Blueprint $table) {
            $table->dropColumn('plan');
        });
    }
};
