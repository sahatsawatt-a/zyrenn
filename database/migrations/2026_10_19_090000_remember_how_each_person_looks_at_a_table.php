<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * How each person last looked at each table in the Tables app (#82):
     * the grid, or a gallery, board, calendar, chart or map, and what that
     * view is drawn by. Theirs alone, in a project too, on any machine.
     */
    public function up(): void
    {
        Schema::create('table_looks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('table_id')->constrained()->cascadeOnDelete();
            $table->string('view', 16);
            // Column names: title, picture, group, date, x, y (a list), chart, sum
            $table->json('options')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'table_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('table_looks');
    }
};
