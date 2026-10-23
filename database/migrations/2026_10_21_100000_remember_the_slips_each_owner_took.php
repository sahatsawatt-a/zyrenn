<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The transfer slips each owner -- a person or a project -- took as paid,
 * by "Check a payment": a slip is taken once, whichever workflow checks it
 * and whichever service checked it, so the same slip sent twice, or to two
 * workflows, pays once.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payment_slips', function (Blueprint $table) {
            $table->id();
            // user_id:5 or project_id:3, as the owner names its column
            $table->string('owner', 40);
            // Of the sending bank and the transfer's reference
            $table->char('hash', 40);
            $table->string('reference', 64)->nullable();
            $table->decimal('amount', 14, 2)->nullable();
            // The run that took it: the same run checking it again still takes it
            $table->foreignId('workflow_run_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamp('taken_at', 3);
            $table->unique(['owner', 'hash']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_slips');
    }
};
