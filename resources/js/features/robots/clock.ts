// The physics's clock (physics.ts): how often it steps and how far one frame
// goes. Apart from the engine itself, which is Rapier's WebAssembly and
// heavy, so a page keeps time by it without loading it.

/** Steps a second: small enough that a servo's arm doesn't shake. */
export const STEP = 1 / 240;
/**
 * Most steps for one frame, a twentieth of a second's: a slower page plays
 * slower than real time rather than let a program or an autopilot, which
 * look once a frame, go too long between looks (a balancer falls).
 */
const MOST_STEPS = 12;
/**
 * The most time one frame moves on, in seconds: the physics's, and so every
 * clock the page keeps beside it -- a move's keys, a program's waits -- so on
 * a slow page they all slow together and never run ahead of the robot.
 */
export const MOST_FRAME = STEP * MOST_STEPS;
