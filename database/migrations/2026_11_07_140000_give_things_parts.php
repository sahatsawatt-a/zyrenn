<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * What is wired to a thing (#168): its parts -- each by its kind, on its
     * pins, with its settings (App\Support\Things\ThingParts) -- and its own
     * settings: which board it is, and how long any output may stay on.
     */
    public function up(): void
    {
        Schema::table('things', function (Blueprint $table) {
            $table->json('parts')->nullable();
            $table->json('settings')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('things', function (Blueprint $table) {
            $table->dropColumn(['parts', 'settings']);
        });
    }
};
