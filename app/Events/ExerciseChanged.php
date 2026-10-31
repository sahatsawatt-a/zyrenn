<?php

namespace App\Events;

use App\Models\Exercise\Exercise;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PresenceChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/**
 * An exercise was saved or deleted, told to everyone else who has it open:
 * its new revision and who made it, not its questions -- the answers are in
 * them. A page with nothing unsaved loads it again; one with changes of its
 * own asks which to keep.
 *
 * - "saved": it has a new revision
 * - "deleted": the exercise itself is gone
 */
class ExerciseChanged implements ShouldBroadcastNow
{
    use InteractsWithSockets;

    public function __construct(
        public Exercise $exercise,
        public string $change,
    ) {}

    public function broadcastOn(): PresenceChannel
    {
        return new PresenceChannel("exercises.{$this->exercise->ref_id}");
    }

    public function broadcastAs(): string
    {
        return 'changed';
    }

    /**
     * @return array<string, mixed>
     */
    public function broadcastWith(): array
    {
        return [
            'change' => $this->change,
            'revision' => $this->exercise->revision,
            'edited_by' => $this->exercise->editor()->value('name'),
        ];
    }
}
