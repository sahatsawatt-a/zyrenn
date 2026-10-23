<?php

namespace App\Mcp\Tools\Designs;

use App\Mcp\Tools\Concerns\ListsThings;
use App\Mcp\Tools\DesignTool;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List 3D designs, most recently edited first, with how many parts each has. Optionally narrow to one folder, or search titles and the designs\' text.')]
class ListDesigns extends DesignTool
{
    use ListsThings;
}
