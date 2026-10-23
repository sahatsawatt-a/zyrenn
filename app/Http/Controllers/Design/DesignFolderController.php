<?php

namespace App\Http\Controllers\Design;

use App\Http\Controllers\FolderController;
use App\Models\Design\DesignFolder;

/**
 * The folders designs are kept in.
 */
class DesignFolderController extends FolderController
{
    protected function folderModel(): string
    {
        return DesignFolder::class;
    }
}
