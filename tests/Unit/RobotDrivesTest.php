<?php

namespace Tests\Unit;

use App\Support\Design\DesignText;
use App\Support\Design\RobotText;
use Tests\TestCase;

/**
 * What moves a robot's joints in the real world (#166), as robotDrives.ts
 * says it: a motor or servo of the Parts library named "by", or "motor
 * none" for one moved by hand -- warned of, never refused.
 */
class RobotDrivesTest extends TestCase
{
    private const BASE = "base: fixed\nfoot: box 40, 40, 10\narm: box 10, 10, 60 at 0, 0, 10\nservo: component system:sg90 at 0, 0, 5\nplate: box 5, 5, 5\n";

    public function test_a_joint_moving_with_nothing_real_to_move_it_is_warned_of_never_refused()
    {
        $read = DesignText::read(self::BASE."shoulder: joint hinge y at 0, 0, 10 parts arm\n");

        $this->assertSame([], $read['problems']);
        $this->assertSame([[
            'line' => 6,
            'message' => 'shoulder turns, but nothing real turns it: name its motor or servo, "by shoulder_servo", or say "motor none" if it is moved by hand',
        ]], RobotText::undriven($read));
    }

    public function test_a_library_servo_or_a_hand_moves_it_and_anything_else_is_said()
    {
        $this->assertSame([], RobotText::undriven(DesignText::read(self::BASE."shoulder: joint hinge y at 0, 0, 10 parts arm by servo\n")));
        $this->assertSame([], RobotText::undriven(DesignText::read(self::BASE."shoulder: joint hinge y at 0, 0, 10 parts arm motor none\n")));
        $this->assertSame(
            [['line' => 6, 'message' => "shoulder is moved by plate, which isn't a motor or servo from the Parts library"]],
            RobotText::undriven(DesignText::read(self::BASE."shoulder: joint hinge y at 0, 0, 10 parts arm by plate\n")),
        );
        $this->assertSame(
            [['line' => 6, 'message' => 'shoulder: there is no part called nothing to move it']],
            DesignText::read(self::BASE."shoulder: joint hinge y at 0, 0, 10 parts arm by nothing\n")['problems'],
        );
    }
}
