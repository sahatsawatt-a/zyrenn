<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * What a part is, as an admin changed it on the Parts page: its use, its
     * ratings, limits, peaks and variants, kept over its record in
     * resources/parts -- by the part ("bb_led", "system:aa_cell").
     */
    public function up(): void
    {
        Schema::create('part_data', function (Blueprint $table) {
            $table->id();
            $table->string('part', 80)->unique();
            $table->json('data');
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('part_data');
    }
};
