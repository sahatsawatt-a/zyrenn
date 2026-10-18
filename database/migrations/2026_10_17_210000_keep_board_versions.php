<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // A board as it was, as a note keeps its versions: taken as it is
        // edited, pinned to keep, and -- before a save that takes a lot away
        // at once -- kept with why, so it can be had back (#66)
        Schema::create('board_versions', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id')->unique();
            $table->foreignId('board_id')->constrained()->cascadeOnDelete();
            $table->string('title');
            $table->json('content')->nullable();
            // Why it was kept, when a save took a lot away: "12 items went"
            $table->string('reason')->nullable();
            $table->timestamp('pinned_at')->nullable();
            $table->string('label', 100)->nullable();
            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('board_versions');
    }
};
