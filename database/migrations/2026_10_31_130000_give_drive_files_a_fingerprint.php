<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Each Drive file's bytes known by their SHA-256, so the same file put in
     * again -- under another name, in another folder -- is known for it.
     */
    public function up(): void
    {
        Schema::table('drive_files', function (Blueprint $table) {
            $table->char('sha256', 64)->nullable()->after('size')->index();
        });
    }

    public function down(): void
    {
        Schema::table('drive_files', function (Blueprint $table) {
            $table->dropColumn('sha256');
        });
    }
};
