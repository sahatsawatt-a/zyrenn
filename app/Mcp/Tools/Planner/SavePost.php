<?php

namespace App\Mcp\Tools\Planner;

use App\Mcp\Tools\PostTool;
use App\Support\Planner\Platforms;
use App\Support\Planner\PostEdits;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\ValidationException;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Plan a post for social media in a project\'s Planner, or change one by its "post" ref_id, sending only what changes. A new one is a draft going to Facebook and Instagram, tomorrow at 10:00 unless "at" says. Each platform -- facebook, instagram, threads, linkedin -- has a version: switched on or off, with words of its own or, left empty, the post\'s. "status" moves it along: "approved" once every platform it goes to takes it (see "problems" in the answer: letters too many, Instagram without a picture), "scheduled" for a time to come -- the project\'s workflow "Publish planned posts" then puts it out -- or back to "draft". Changing what an approved or scheduled post says makes it a draft again. Pictures are files in the project\'s Drive (upload-file or request-upload, with the same "project").')]
class SavePost extends PostTool
{
    protected function arguments(JsonSchema $schema): array
    {
        $version = $schema->object([
            'on' => $schema->boolean()->description('Whether it goes to this platform.'),
            'text' => $schema->string()->max(70000)->description('Its own words there; "" for the post\'s.'),
        ]);

        return [
            'post' => $schema->string()->max(16)->description('The post to change, by its ref_id (see list-posts). Left out, a new one.'),
            'title' => $schema->string()->max(200)->description('What it is, for the team: never posted.'),
            'text' => $schema->string()->max(70000)->description('What it says, written once for every platform.'),
            'pictures' => $schema->array()->max(PostEdits::MOST_PICTURES)->items($schema->string()->max(2048))->description('Its pictures or video, in order: each a file in the project\'s Drive, by its ref_id or as "/drive/files/<ref_id>". Replaces the ones it had; [] for none.'),
            'versions' => $schema->object(array_combine(Platforms::keys(), array_fill(0, count(Platforms::keys()), $version)))->description('Each platform\'s version, by its name; only those sent change, and only what is sent of each.'),
            'at' => $schema->string()->max(40)->description('When it goes, as an ISO 8601 time with its offset, e.g. "2026-12-01T10:00:00+07:00".'),
            'status' => $schema->string()->enum(PostEdits::MOVES)->description('"approved", "scheduled", or back to "draft".'),
        ];
    }

    public function handle(Request $request): ResponseFactory
    {
        $project = $this->targetProject($request, changes: true);
        $user = $this->targetUser($request);
        $validated = $request->validate([
            'post' => ['sometimes', 'string', 'max:16'],
            'title' => ['sometimes', 'string', 'max:200'],
            'text' => ['sometimes', 'nullable', 'string', 'max:70000'],
            'pictures' => ['sometimes', 'array', 'max:'.PostEdits::MOST_PICTURES],
            'pictures.*' => ['string', 'max:2048'],
            'versions' => ['sometimes', 'array'],
            'versions.*.on' => ['sometimes', 'boolean'],
            'versions.*.text' => ['sometimes', 'nullable', 'string', 'max:70000'],
            'at' => ['sometimes', 'nullable', 'date'],
            'status' => ['sometimes', 'in:'.implode(',', PostEdits::MOVES)],
        ]);

        $new = ! isset($validated['post']);
        $post = $new ? PostEdits::make($project, $user, $validated['at'] ?? null) : $this->postOf($project, $validated['post']);
        $changes = array_intersect_key($validated, array_flip(['title', 'text', 'versions', 'at']));

        // Each picture a file of the project's Drive, kept with its name
        if (array_key_exists('pictures', $validated)) {
            $changes['pictures'] = array_map(function (string $named) use ($project) {
                $ref = preg_match('#^(?:/drive/files/)?([A-Za-z0-9]+)$#', trim($named), $found) === 1 ? $found[1] : '';
                $file = $ref === '' ? null : $project->driveFiles()->where('ref_id', $ref)->first();

                return $file === null
                    ? throw ValidationException::withMessages(['pictures' => "\"{$named}\" is not a file in \"{$project->name}\"'s Drive: upload it there first."])
                    : ['src' => "/drive/files/{$file->ref_id}", 'name' => $file->name];
            }, array_values($validated['pictures']));
        }

        if ($changes !== []) {
            PostEdits::apply($post, $changes, $user);
        }

        if (isset($validated['status']) && $validated['status'] !== $post->status) {
            try {
                PostEdits::move($post, $validated['status'], $user);
            } catch (ValidationException $e) {
                // Made all the same: said, so it is changed rather than made again
                throw $new ? ValidationException::withMessages(['status' => $e->validator->errors()->first()." It is kept as a {$post->status}: change it as \"post\": \"{$post->ref_id}\"."]) : $e;
            }
        }

        return Response::structured($this->described($post->refresh()));
    }
}
