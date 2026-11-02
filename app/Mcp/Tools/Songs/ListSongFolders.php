<?php

namespace App\Mcp\Tools\Songs;

use App\Mcp\Tools\Concerns\ListsFolders;
use App\Mcp\Tools\SongTool;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List every song folder as a path (e.g. "Demos/2026"), with how many songs sit directly in it. Song folders are their own tree. Pass a path as "folder" to list-songs, create-song or update-song.')]
class ListSongFolders extends SongTool
{
    use ListsFolders;
}
