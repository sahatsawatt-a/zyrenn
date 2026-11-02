<?php

namespace App\Mcp\Tools\Songs;

use App\Mcp\Tools\Concerns\ListsThings;
use App\Mcp\Tools\SongTool;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List songs (the Music app), most recently edited first, with how many tracks each has and how long it plays. Optionally narrow to one folder, or search titles.')]
class ListSongs extends SongTool
{
    use ListsThings;
}
