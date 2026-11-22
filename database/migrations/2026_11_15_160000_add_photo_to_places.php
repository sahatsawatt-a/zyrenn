<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A saved place can have a photo of its own: a picture in its owner's
     * Drive ("/drive/files/<ref_id>") or an https link. Kept apart from
     * `details`, which a Google lookup replaces whole.
     */
    public function up(): void
    {
        Schema::table('places', function (Blueprint $table) {
            $table->string('photo', 2048)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('places', function (Blueprint $table) {
            $table->dropColumn('photo');
        });
    }
};
