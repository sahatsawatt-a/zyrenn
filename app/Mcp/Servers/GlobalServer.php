<?php

namespace App\Mcp\Servers;

use App\Mcp\Tools\Users\ListUsers;
use App\Models\Note\NoteVersion;
use Illuminate\Support\Facades\Context;
use Laravel\Mcp\Server;
use Laravel\Mcp\Server\Attributes\Name;
use Laravel\Mcp\Server\Attributes\Version;

#[Name('Zyrenn (admin)')]
#[Version('1.0.0')]
class GlobalServer extends Server
{
    protected function boot(): void
    {
        $this->instructions = Instructions::text(global: true);
        $this->tools = [new ListUsers, ...Toolset::tools(global: true)];

        // A note saved here is saved over MCP, as its history says
        Context::addHidden(NoteVersion::VIA_CONTEXT, 'mcp');
    }
}
