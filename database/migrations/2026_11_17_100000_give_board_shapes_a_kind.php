<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Things of one's own made on a board are of a kind (#187): a shape for
     * any board's library, or a floor plan's room type -- with a revision,
     * which the rooms following the type are put down again from. Its size
     * to the hundredth of a unit: a room type is flipped within it.
     */
    public function up(): void
    {
        Schema::table('board_shapes', function (Blueprint $table) {
            $table->string('kind', 16)->default('shape')->after('created_by');
            $table->unsignedInteger('revision')->default(1)->after('height');
            $table->index(['user_id', 'kind']);
            $table->index(['project_id', 'kind']);
            $table->decimal('width', 10, 2)->change();
            $table->decimal('height', 10, 2)->change();
        });
    }

    public function down(): void
    {
        Schema::table('board_shapes', function (Blueprint $table) {
            $table->dropIndex(['user_id', 'kind']);
            $table->dropIndex(['project_id', 'kind']);
            $table->dropColumn(['kind', 'revision']);
            $table->unsignedInteger('width')->change();
            $table->unsignedInteger('height')->change();
        });
    }
};
