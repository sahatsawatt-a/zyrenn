<?php

namespace App\Http\Controllers\Chat;

use App\Http\Controllers\Controller;
use App\Models\Chat\ChatMessage;
use App\Models\Chat\ChatRoom;
use App\Models\Drive\DriveFile;
use App\Support\Ai\AiFailed;
use App\Support\Chat\ChatEngine;
use App\Support\Folders;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ChatMessageController extends Controller
{
    /**
     * Say something in the room -- words, a file or a place, or both -- and stream the
     * agent's answer back as it is written.
     *
     * The answer is a server-sent stream of events: "user" (what was kept of
     * the message), "delta" for each piece of the answer, then "done" -- or
     * "error" with a reason. A room without an agent simply ends after "user".
     */
    public function store(Request $request, ChatRoom $room, ChatEngine $engine): StreamedResponse
    {
        Gate::authorize('post', $room);

        $validated = $request->validate([
            'content' => ['required_without_all:upload,file,place', 'nullable', 'string', 'max:20000'],
            'upload' => ['nullable', 'file', ...DriveFile::sizeRule($request)],
            // One already in the Drive, by its ref_id, in place of an upload
            'file' => ['nullable', 'string', 'max:16', 'prohibits:upload'],
            // A place to show on a map, in place of a file
            'place' => ['nullable', 'array', 'prohibits:upload,file'],
            'place.lat' => ['required_with:place', 'numeric', 'between:-90,90'],
            'place.lng' => ['required_with:place', 'numeric', 'between:-180,180'],
            'place.title' => ['nullable', 'string', 'max:200'],
            'place.address' => ['nullable', 'string', 'max:300'],
            // A note among the project, in a customer's chat: kept here, never sent out
            'internal' => ['nullable', 'boolean'],
        ]);
        $internal = $room->kind === ChatRoom::CUSTOMER && $request->boolean('internal');

        // A file goes with it: kept in the Drive of whoever's chat this is,
        // where everyone in the chat can open it
        $file = null;

        if ($request->hasFile('upload')) {
            $owner = $room->driveOwner() ?? throw ValidationException::withMessages([
                'upload' => __('A file can be sent in your own chats and in a project\'s, not in a chat between two people.'),
            ]);
            $file = DriveFile::store($request->file('upload'), $owner, Folders::ensure($owner->driveFolders(), ChatRoom::DRIVE_FOLDER, $request->user()), $request->user());
        }

        if (filled($validated['file'] ?? null)) {
            // Only from the Drive everyone in the chat can open
            $file = $room->driveOwner()?->driveFiles()->where('ref_id', $validated['file'])->first()
                ?? throw ValidationException::withMessages(['file' => __('That file is not in this chat\'s Drive.')]);
        }

        $said = $room->say($request->user(), $validated['content'] ?? '', [
            'file' => $file?->ref_id,
            'place' => ChatMessage::placeOf($validated['place'] ?? null),
            'internal' => $internal,
        ]);

        // One's own room is named after what it was first about, until it is named
        if ($room->kind === ChatRoom::PERSONAL && $room->title === '') {
            $room->update(['title' => mb_strimwidth(preg_replace('/\s+/', ' ', trim($said->content)) ?: (string) ($file->name ?? $said->meta['place']['title'] ?? 'A place'), 0, 60, '…')]);
        }

        return response()->stream(function () use ($room, $said, $engine) {
            // Keep what the agent wrote even if the page was closed on it
            ignore_user_abort(true);

            $send = function (string $event, array $data) {
                echo "event: {$event}\ndata: ".json_encode($data)."\n\n";

                if (ob_get_level() > 0) {
                    ob_flush();
                }

                flush();
            };

            $send('user', ['message' => $said->toChat($room->kind), 'title' => $room->titleFor($said->author), 'status' => $room->status]);

            if (! $room->hasAgent()) {
                $send('done', ['message' => null]);

                return;
            }

            try {
                $answer = $engine->reply($room, function (string $piece) use ($send) {
                    $send('delta', ['text' => $piece]);

                    return ! connection_aborted();
                });

                $send('done', ['message' => $answer?->toChat()]);
            } catch (AiFailed $e) {
                $send('error', ['message' => $e->getMessage()]);
            }
        }, 200, [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-cache, no-transform',
            // So a proxy hands each piece on as it comes
            'X-Accel-Buffering' => 'no',
        ]);
    }
}
