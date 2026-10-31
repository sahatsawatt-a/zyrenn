<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * An exercise anyone with its link may do, as notes are shared: the
     * link's secret, kept until sharing is switched off, and when it was
     * shared. A try through the link is a signed-in person's, or a guest's
     * -- the name they gave, and a secret kept in their browser so they come
     * back to their own tries on it.
     */
    public function up(): void
    {
        Schema::table('exercises', function (Blueprint $table) {
            $table->string('share_token', 48)->nullable()->unique();
            $table->timestamp('shared_at')->nullable();
        });

        Schema::table('exercise_attempts', function (Blueprint $table) {
            $table->unsignedBigInteger('user_id')->nullable()->change();
            $table->string('guest_name', 80)->nullable();
            $table->string('guest_key', 64)->nullable();

            $table->index(['exercise_id', 'guest_key']);
        });

        // A try is someone's: a person's or a guest's, never both, never neither
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('alter table exercise_attempts add constraint exercise_attempts_one_doer check ((user_id is null) <> (guest_key is null))');
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('alter table exercise_attempts drop constraint if exists exercise_attempts_one_doer');
        }

        DB::table('exercise_attempts')->whereNull('user_id')->delete();

        Schema::table('exercise_attempts', function (Blueprint $table) {
            $table->dropIndex(['exercise_id', 'guest_key']);
            $table->dropColumn(['guest_name', 'guest_key']);
            $table->unsignedBigInteger('user_id')->nullable(false)->change();
        });

        Schema::table('exercises', function (Blueprint $table) {
            $table->dropUnique(['share_token']);
            $table->dropColumn(['share_token', 'shared_at']);
        });
    }
};
