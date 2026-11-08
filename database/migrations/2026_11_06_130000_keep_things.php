<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Things: real boards -- an ESP32 on a robot, a sensor by the door --
     * that talk to the app over its own MQTT broker (#147). Each logs in
     * with its ref and its secret, which is kept so its starter sketch can
     * show it again. What it last said, and when, is kept with it.
     */
    public function up(): void
    {
        Schema::create('things', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $table->foreignId('user_id')->nullable()->constrained()->cascadeOnDelete();
            $table->foreignId('project_id')->nullable()->constrained()->cascadeOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('name', 80);
            // Encrypted by the model: shown again in its sketch
            $table->text('secret');
            // Logged in to the broker now
            $table->boolean('online')->default(false);
            $table->timestamp('last_seen_at')->nullable();
            $table->json('last_message')->nullable();
            $table->timestamps();

            $table->index('user_id');
            $table->index('project_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('things');
    }
};
