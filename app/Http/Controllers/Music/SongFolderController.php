<?php

namespace App\Http\Controllers\Music;

use App\Http\Controllers\FolderController;
use App\Models\Music\SongFolder;

/**
 * The folders songs are kept in.
 */
class SongFolderController extends FolderController
{
    protected function folderModel(): string
    {
        return SongFolder::class;
    }
}
