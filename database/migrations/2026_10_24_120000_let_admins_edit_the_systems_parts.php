<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * The system's own parts made editable by its admins (#107): a design
     * that stands in for one kept with the code -- "system:aa_cell", or a
     * breadboard part's model, "model:bb_resistor" -- says which; and a
     * breadboard part's drawing, as its SVG, by the part.
     */
    public function up(): void
    {
        Schema::table('designs', function (Blueprint $table) {
            $table->string('system_name', 80)->nullable()->unique();
        });

        Schema::create('part_arts', function (Blueprint $table) {
            $table->id();
            $table->string('symbol', 80)->unique();
            $table->longText('svg');
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('part_arts');

        Schema::table('designs', function (Blueprint $table) {
            $table->dropUnique(['system_name']);
            $table->dropColumn('system_name');
        });
    }
};
