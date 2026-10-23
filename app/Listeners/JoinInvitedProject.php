<?php

namespace App\Listeners;

use App\Models\User;
use App\Support\Projects\Invitations;
use Illuminate\Auth\Events\Login;
use Illuminate\Auth\Events\Registered;

/**
 * Someone who followed an invitation's link and then signed up, or signed
 * in, with the address it was for joins the project it asked them into
 * (#72). The link waits in the session from the moment it was opened.
 */
class JoinInvitedProject
{
    public function handle(Login|Registered $event): void
    {
        $session = request()->hasSession() ? request()->session() : null;
        $secret = $session?->get('invitation');

        if (! is_string($secret) || ! $event->user instanceof User) {
            return;
        }

        if (Invitations::accept($secret, $event->user) !== null) {
            $session->forget('invitation');
        }
    }
}
