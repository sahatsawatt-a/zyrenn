<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A thing's readings kept for days (#173): one point a minute for each
     * reading -- its path, as its parts name it -- the minute's average, low
     * and high (as calibrated), and how many readings made it. Old points go
     * on a schedule (things:prune-history).
     */
    public function up(): void
    {
        Schema::create('thing_readings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('thing_id')->constrained()->cascadeOnDelete();
            $table->string('path', 64);
            $table->timestamp('minute');
            $table->double('avg');
            $table->double('low');
            $table->double('high');
            $table->unsignedInteger('count')->default(1);

            $table->unique(['thing_id', 'path', 'minute']);
            $table->index(['thing_id', 'minute']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('thing_readings');
    }
};
