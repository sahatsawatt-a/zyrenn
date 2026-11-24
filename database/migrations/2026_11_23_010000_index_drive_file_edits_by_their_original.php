<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * The Drive's list counts each file's edited copies (source_id), once for
     * every file shown. A foreign key makes no index on PostgreSQL, so each
     * count read the whole table: ~0.36 ms a file over 2,700 files, growing
     * with the Drive. With one, each is a lookup.
     */
    public function up(): void
    {
        Schema::table('drive_files', function (Blueprint $table) {
            $table->index('source_id');
        });
    }

    public function down(): void
    {
        Schema::table('drive_files', function (Blueprint $table) {
            $table->dropIndex(['source_id']);
        });
    }
};
