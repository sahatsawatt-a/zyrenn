<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // Someone asked into a project before they have an account: by their
        // email and with a role, through a link that joins them once and runs
        // out after a week (#72)
        Schema::create('project_invitations', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id')->unique();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->string('email');
            $table->string('role', 16);
            $table->foreignId('invited_by')->nullable()->constrained('users')->nullOnDelete();
            // The link's secret, kept only as its hash
            $table->string('token', 64)->unique();
            $table->timestamp('expires_at');
            // Who was told, and how: the run of the project's invitation
            // workflow that sent it, when there was one
            $table->timestamp('sent_at')->nullable();
            $table->string('sent_run', 32)->nullable();
            $table->timestamp('accepted_at')->nullable();
            $table->foreignId('accepted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['project_id', 'email']);
        });

        // The workflow of the project's that sends its invitations
        Schema::table('projects', function (Blueprint $table) {
            $table->foreignId('invite_workflow_id')->nullable()->constrained('workflows')->nullOnDelete();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('projects', function (Blueprint $table) {
            $table->dropConstrainedForeignId('invite_workflow_id');
        });
        Schema::dropIfExists('project_invitations');
    }
};
