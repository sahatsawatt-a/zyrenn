<?php

namespace App\Support\Exercise;

use RuntimeException;

/**
 * Something about an exercise that can't be kept or done as asked: a
 * question written wrong, an attempt past the number allowed, an answer
 * given twice. Its message is said to whoever asked.
 */
class ExerciseProblem extends RuntimeException {}
