<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A whole folder of exercises shared by one link: the link's secret and
     * when it was shared, as for one exercise. A link follows the folder until
     * told not to (share_later, set on sharing); then only the exercises in it
     * at that moment count.
     */
    public function up(): void
    {
        Schema::table('exercise_folders', function (Blueprint $table) {
            $table->string('share_token', 48)->nullable()->unique();
            $table->timestamp('shared_at')->nullable();
            $table->boolean('share_later')->default(false);
            $table->jsonb('share_exercises')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('exercise_folders', function (Blueprint $table) {
            $table->dropUnique(['share_token']);
            $table->dropColumn(['share_token', 'shared_at', 'share_later', 'share_exercises']);
        });
    }
};
