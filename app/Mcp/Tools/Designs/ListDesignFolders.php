<?php

namespace App\Mcp\Tools\Designs;

use App\Mcp\Tools\Concerns\ListsFolders;
use App\Mcp\Tools\DesignTool;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List every design folder as a path (e.g. "Sensors/Cases"), with how many designs sit directly in it. Design folders are their own tree. Pass a path as "folder" to list-designs, create-design or update-design.')]
class ListDesignFolders extends DesignTool
{
    use ListsFolders;
}
