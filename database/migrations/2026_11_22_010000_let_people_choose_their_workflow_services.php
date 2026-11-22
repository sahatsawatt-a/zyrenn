<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * The services a person's step palette shows, of the many a workflow can
     * reach: null shows every one.
     */
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->json('workflow_services')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('workflow_services');
        });
    }
};
