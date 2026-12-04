<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A saved place says what it is in a few words; what there is more to say
     * is in notes, which it links to, in order.
     */
    public function up(): void
    {
        Schema::create('note_place', function (Blueprint $table) {
            $table->foreignId('place_id')->constrained()->cascadeOnDelete();
            $table->foreignId('note_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('position')->default(0);

            $table->primary(['place_id', 'note_id']);
            $table->index('note_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('note_place');
    }
};
