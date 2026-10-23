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
        // How each Drive picture looks, as the picture model (docker/dino) sees
        // it, for "Find similar" (#75): its vector, packed as 32-bit floats and
        // base64'd, and which model made it -- only the same model's compare
        Schema::create('drive_picture_vectors', function (Blueprint $table) {
            $table->id();
            $table->foreignId('drive_file_id')->unique()->constrained('drive_files')->cascadeOnDelete();
            $table->string('model', 120);
            $table->text('vector');
            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('drive_picture_vectors');
    }
};
