<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Each version of a note says who saved what it holds, how -- in the
     * editor, over MCP, a restore -- and how many of its blocks that changed
     * from the version before: a save that changed nothing shows as 0. The
     * note says how it was last saved, for a version kept after (#114).
     */
    public function up(): void
    {
        Schema::table('notes', function (Blueprint $table) {
            $table->string('saved_via', 16)->nullable();
        });

        Schema::table('note_versions', function (Blueprint $table) {
            $table->foreignId('user_id')->nullable()->after('note_id')->constrained()->nullOnDelete();
            $table->string('via', 16)->nullable()->after('user_id');
            $table->unsignedInteger('blocks')->nullable()->after('via');
        });
    }

    public function down(): void
    {
        Schema::table('notes', function (Blueprint $table) {
            $table->dropColumn('saved_via');
        });

        Schema::table('note_versions', function (Blueprint $table) {
            $table->dropConstrainedForeignId('user_id');
            $table->dropColumn(['via', 'blocks']);
        });
    }
};
