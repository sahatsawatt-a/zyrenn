<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A table's colour rules, in the order they are tried: kept with the
     * table, so everyone who may see it sees them. None until someone adds one.
     */
    public function up(): void
    {
        Schema::table('tables', function (Blueprint $table) {
            $table->jsonb('format_rules')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('tables', function (Blueprint $table) {
            $table->dropColumn('format_rules');
        });
    }
};
