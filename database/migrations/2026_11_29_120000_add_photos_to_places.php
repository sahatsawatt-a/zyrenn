<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A saved place can have several photos, in order; the first is its
     * cover, kept in `photo` too, which the map and the list draw. A place
     * that has a photo starts with it as its one photo.
     */
    public function up(): void
    {
        Schema::table('places', function (Blueprint $table) {
            $table->json('photos')->nullable();
        });

        DB::table('places')->whereNotNull('photo')->orderBy('id')->each(function (object $place) {
            DB::table('places')->where('id', $place->id)->update(['photos' => json_encode([$place->photo])]);
        });
    }

    public function down(): void
    {
        Schema::table('places', function (Blueprint $table) {
            $table->dropColumn('photos');
        });
    }
};
