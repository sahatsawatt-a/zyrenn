<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Whether the browser underlines misspelt words in what a person writes:
     * on unless they turn it off (Settings → Appearance). Code, diagram
     * sources and link addresses are never checked either way.
     */
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->boolean('spellcheck')->default(true)->after('apps');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('spellcheck');
        });
    }
};
