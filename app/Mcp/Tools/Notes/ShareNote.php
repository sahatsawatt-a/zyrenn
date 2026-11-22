<?php

namespace App\Mcp\Tools\Notes;

use App\Mcp\Tools\Concerns\SharesThing;
use App\Mcp\Tools\NoteTool;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Turn a note\'s public link on or off. On, anyone with the link can read the note and the pictures in it, with no account. Off, the link stops working. Only do this when the user asked for it.')]
class ShareNote extends NoteTool
{
    use SharesThing;
}
