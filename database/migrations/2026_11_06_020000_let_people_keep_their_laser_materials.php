<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A person's own laser materials: the thickness, kerf, speed and passes they
     * tested for each sheet they cut, kept with them on every device.
     */
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->json('cad_materials')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('cad_materials');
        });
    }
};
