<?php

namespace App\Mcp\Tools\Tickets;

use App\Mcp\Tools\TicketTool;
use App\Models\Drive\DriveFile;
use App\Models\Project;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\ValidationException;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Say something in a ticket\'s discussion -- what was done, found or decided on the way, a question, a film of it working -- as a message from you that everyone in it sees at once. The ticket\'s "body" stays the ground truth: what it is, why, and what counts as done; updates go here instead of being added to it. "words" is Markdown. "pictures" are files in the project\'s Drive ("/drive/files/<ref_id>", as upload-file or a browser run gives them; videos too), shown under the words. Starts the discussion if the ticket has none. get-ticket shows its latest messages.')]
class CommentOnTicket extends TicketTool
{
    /** Pictures and videos one comment may carry. */
    private const MOST_PICTURES = 12;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'number' => $schema->integer()->description('The ticket\'s number in its project, e.g. 12 for #12.')->required(),
            'words' => $schema->string()->max(20000)->description('What to say, as Markdown.'),
            'pictures' => $schema->array()->max(self::MOST_PICTURES)->items($schema->string()->max(2048))->description('Files in the project\'s Drive to show with it, each as "/drive/files/<ref_id>" -- pictures or videos.'),
        ];
    }

    public function handle(Request $request): ResponseFactory
    {
        // Anyone in the project may talk a ticket over, as on its page
        $project = $this->targetProject($request);
        $validated = $request->validate([
            'number' => ['required', 'integer', 'min:1'],
            'words' => ['required_without:pictures', 'nullable', 'string', 'max:20000'],
            'pictures' => ['required_without:words', 'array', 'max:'.self::MOST_PICTURES],
            'pictures.*' => ['string', 'max:2048'],
        ], [
            'words.required_without' => 'Say something in "words", or show something in "pictures".',
        ]);

        $user = $this->targetUser($request);
        $ticket = $this->ticketNumbered($project, (int) $validated['number']);
        $files = $this->driveFiles($project, $validated['pictures'] ?? []);
        $room = $ticket->discussion($user);

        // The words with the first picture under them; any more go on after,
        // and the chat draws pictures sent together as one album
        $first = array_shift($files);
        $said = [$room->say($user, trim((string) ($validated['words'] ?? '')), [
            'file' => $first?->ref_id,
            'markdown' => true,
        ])];

        foreach ($files as $file) {
            $said[] = $room->say($user, '', ['file' => $file->ref_id]);
        }

        return Response::structured([
            'ticket' => $ticket->number,
            'said' => count($said),
            'discussion' => $this->discussionOf($ticket->fresh() ?? $ticket),
        ]);
    }

    /**
     * The project's Drive files the comment shows, in the order given.
     *
     * @param  list<string>  $pictures
     * @return list<DriveFile>
     */
    private function driveFiles(Project $project, array $pictures): array
    {
        $files = [];

        foreach ($pictures as $at => $src) {
            $ref = preg_match('#^(?:https?://[^/]+)?/drive/files/([A-Za-z0-9]+)(?:[?\#].*)?$#', trim($src), $match) ? $match[1] : null;
            $file = $ref ? $project->driveFiles()->where('ref_id', $ref)->first() : null;

            if (! $file) {
                throw ValidationException::withMessages([
                    "pictures.{$at}" => "\"{$src}\" is not a file in {$project->name}'s Drive. Upload it there first (upload-file or request-upload, with this project), then use the \"url\" it gives.",
                ]);
            }

            $files[] = $file;
        }

        return $files;
    }
}
