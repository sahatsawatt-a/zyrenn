<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * The code a ticket is about: the commits, pull requests, branches or
     * tags it was found in and fixed in (App\Support\Tickets\CodeRefs).
     */
    public function up(): void
    {
        Schema::table('tickets', function (Blueprint $table) {
            $table->json('code')->nullable()->after('browser_check');
        });
    }

    public function down(): void
    {
        Schema::table('tickets', function (Blueprint $table) {
            $table->dropColumn('code');
        });
    }
};
