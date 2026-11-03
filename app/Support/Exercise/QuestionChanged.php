<?php

namespace App\Support\Exercise;

/**
 * An answer to a question as it no longer is: the page was opened before the
 * question changed, and marking it against what is there now would be marking
 * someone against words they never saw. Nothing is kept; the page loads it
 * again.
 */
class QuestionChanged extends ExerciseProblem
{
    public function __construct()
    {
        parent::__construct('This question changed while you had it open. Here it is as it is now.');
    }
}
