<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A table's saved views: a name for its filters, sort, hidden columns and
     * how it is drawn, shared with everyone who may see the table. At most one
     * is what the table opens on.
     */
    public function up(): void
    {
        Schema::create('table_saved_views', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $table->foreignId('table_id')->constrained('tables')->cascadeOnDelete();
            $table->string('name', 120);
            $table->jsonb('settings');
            $table->boolean('is_default')->default(false);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('table_saved_views');
    }
};
