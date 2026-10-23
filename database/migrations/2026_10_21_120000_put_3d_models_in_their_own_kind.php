<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * 3D models in the Drive have a kind of their own, "model", so they open in
 * the viewer and can be listed apart. Those already in were filed under
 * "other", "doc" (an ASCII STL is text) or "archive" by what they were.
 */
return new class extends Migration
{
    private const EXTENSIONS = ['stl', 'glb', 'gltf', 'obj', '3mf', 'ply'];

    public function up(): void
    {
        DB::table('drive_files')->whereIn(DB::raw('lower(ext)'), self::EXTENSIONS)->update(['kind' => 'model']);
    }

    public function down(): void
    {
        DB::table('drive_files')->where('kind', 'model')->update(['kind' => 'other']);
    }
};
