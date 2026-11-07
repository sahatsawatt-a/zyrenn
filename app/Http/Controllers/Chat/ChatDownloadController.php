<?php

namespace App\Http\Controllers\Chat;

use App\Http\Controllers\Controller;
use App\Models\Chat\ChatRoom;
use App\Support\Chat\ChatTranscript;
use App\Support\TextFile;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

class ChatDownloadController extends Controller
{
    /**
     * A room's messages as a Markdown file, for whoever may read the room:
     * the times in the zone the page gives (its reader's), a range of days
     * when asked, and a customer's chat with or without its team's notes.
     */
    public function __invoke(Request $request, ChatRoom $room): Response
    {
        Gate::authorize('view', $room);

        $asked = $request->validate([
            'zone' => ['nullable', 'string', 'timezone:all'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'notes' => ['nullable', 'boolean'],
        ]);

        $text = ChatTranscript::of(
            $room,
            $request->user(),
            $asked['zone'] ?? config('app.timezone'),
            $asked['from'] ?? null,
            $asked['to'] ?? null,
            $request->boolean('notes', true),
        );

        return TextFile::download($text, ($room->titleFor($request->user()) ?: 'Chat').' - chat', 'md', 'text/markdown');
    }
}
