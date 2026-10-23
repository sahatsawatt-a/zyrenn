<?php

namespace App\Mcp\Tools\Designs;

use App\Mcp\Tools\Concerns\DeletesThing;
use App\Mcp\Tools\DesignTool;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;

#[IsDestructive]
#[Description('Permanently delete a design. Files exported from it to the Drive stay there.')]
class DeleteDesign extends DesignTool
{
    use DeletesThing;
}
