<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('voices', function (Blueprint $table) {
            // The recording chosen for each language, by its sentence's number: {"mixed": 10, "en": 303};
            // a language left out is chosen for itself
            $table->json('clips')->nullable()->after('clip');
        });
    }

    public function down(): void
    {
        Schema::table('voices', function (Blueprint $table) {
            $table->dropColumn('clips');
        });
    }
};
