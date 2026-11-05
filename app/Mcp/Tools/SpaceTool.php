<?php

namespace App\Mcp\Tools;

use App\Models\Drive\DriveFolder;
use App\Models\Owner;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A tool for what belongs to a person or a project and isn't kept in folders:
 * knowledge bases, agents, connections. The folders named here are never used.
 *
 * @extends ScopedTool<DriveFolder>
 */
abstract class SpaceTool extends ScopedTool
{
    protected function folders(Owner $owner): HasMany
    {
        return $owner->driveFolders();
    }
}
