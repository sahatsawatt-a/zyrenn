<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A Drive file shared with anyone who has its link, until a date (or with no
 * end): its link's token, and when it stops working.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('drive_files', function (Blueprint $table) {
            $table->string('share_token', 64)->nullable()->unique();
            $table->timestamp('share_until')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('drive_files', function (Blueprint $table) {
            $table->dropColumn(['share_token', 'share_until']);
        });
    }
};
