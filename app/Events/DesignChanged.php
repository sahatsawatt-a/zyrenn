<?php

namespace App\Events;

use App\Models\Design\Design;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PresenceChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/**
 * A design was saved or deleted, told to everyone else who has it open. Not
 * the design itself -- a long one may be more than a socket message should carry
 * -- just its new revision and who made it: a page with nothing unsaved
 * loads it again; one with changes of its own asks which to keep.
 *
 * - "saved": it has a new revision
 * - "deleted": the design itself is gone
 */
class DesignChanged implements ShouldBroadcastNow
{
    use InteractsWithSockets;

    public function __construct(
        public Design $design,
        public string $change,
    ) {}

    public function broadcastOn(): PresenceChannel
    {
        return new PresenceChannel("designs.{$this->design->ref_id}");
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
            'revision' => $this->design->revision,
            'edited_by' => $this->design->editor()->value('name'),
        ];
    }
}
