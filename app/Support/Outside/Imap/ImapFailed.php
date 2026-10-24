<?php

namespace App\Support\Outside\Imap;

use RuntimeException;

/** A mail server that could not be reached, signed in to, or did not do what was asked: said in words. */
class ImapFailed extends RuntimeException {}
