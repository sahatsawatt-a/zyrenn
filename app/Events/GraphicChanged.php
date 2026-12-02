<?php

namespace App\Events;

use App\Models\Graphic\Graphic;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PresenceChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/**
 * A graphic was saved or deleted, told to everyone else who has it open. Not
 * the graphic itself -- a long one may be more than a socket message should carry
 * -- just its new revision and who made it: a page with nothing unsaved
 * loads it again; one with changes of its own asks which to keep.
 *
 * - "saved": it has a new revision
 * - "deleted": the graphic itself is gone
 */
class GraphicChanged implements ShouldBroadcastNow
{
    use InteractsWithSockets;

    public function __construct(
        public Graphic $graphic,
        public string $change,
    ) {}

    public function broadcastOn(): PresenceChannel
    {
        return new PresenceChannel("graphics.{$this->graphic->ref_id}");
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
            'revision' => $this->graphic->revision,
            'edited_by' => $this->graphic->editor()->value('name'),
        ];
    }
}
