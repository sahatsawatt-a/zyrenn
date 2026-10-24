<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A note anyone with its link may read, without signing in: the link's
     * secret, kept until sharing is switched off, and when it was shared.
     */
    public function up(): void
    {
        Schema::table('notes', function (Blueprint $table) {
            $table->string('share_token', 48)->nullable()->unique();
            $table->timestamp('shared_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('notes', function (Blueprint $table) {
            $table->dropUnique(['share_token']);
            $table->dropColumn(['share_token', 'shared_at']);
        });
    }
};
