<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * The values a try's questions came out with, by question id, for those
     * whose numbers or names change each try: it keeps them if the question is
     * changed while it is going.
     */
    public function up(): void
    {
        Schema::table('exercise_attempts', function (Blueprint $table) {
            $table->jsonb('drawn')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('exercise_attempts', function (Blueprint $table) {
            $table->dropColumn('drawn');
        });
    }
};
