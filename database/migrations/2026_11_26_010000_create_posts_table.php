<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * The content planner's posts (#198): what a project puts out on social
     * media, planned on a calendar and published through a workflow.
     */
    public function up(): void
    {
        Schema::create('posts', function (Blueprint $table) {
            $table->id();
            $table->string('ref_id', 16)->unique();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            // What it is, for the people planning it; never posted
            $table->string('title', 200)->default('');
            // What it says, once: each platform's version may say it its own way
            $table->text('text')->default('');
            // Its pictures and videos, each where it lives -- the Drive, or a link -- and its name
            $table->json('pictures')->nullable();
            // Each platform it may go to: whether it goes, and its own words (empty, the post's)
            $table->json('versions')->nullable();
            // When it goes out
            $table->timestampTz('at')->nullable();
            $table->string('status', 16)->default('draft');
            // How each platform took it, once published: posted with its address, or why not
            $table->json('results')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['project_id', 'at']);
            // What is due: scheduled posts whose time has come
            $table->index(['status', 'at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('posts');
    }
};
