<?php

namespace App\Mcp\Tools\Songs;

use App\Mcp\Tools\Concerns\DeletesThing;
use App\Mcp\Tools\SongTool;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;

#[IsDestructive]
#[Description('Permanently delete a song. Its recorded takes and exported WAV files stay in the Drive.')]
class DeleteSong extends SongTool
{
    use DeletesThing;
}
