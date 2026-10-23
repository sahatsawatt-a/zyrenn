<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('voices', function (Blueprint $table) {
            // Which of one's recordings a copied voice copies: one in the sentence's language (match),
            // or always the first one kept (first)
            $table->string('clip', 8)->default('match')->after('picked');
        });
    }

    public function down(): void
    {
        Schema::table('voices', function (Blueprint $table) {
            $table->dropColumn('clip');
        });
    }
};
