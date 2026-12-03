<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'mcp' => [
        // Bearer token for the app-level MCP server (/mcp/global); leave empty to disable it
        'global_token' => env('MCP_GLOBAL_TOKEN'),
    ],

    'chat' => [
        // What "localhost" means in a connection when the app runs in a container: empty finds
        // the machine the container runs on by itself; a name or an address says where; "off" is literal
        'localhost_as' => env('CHAT_LOCALHOST_AS'),
        // Whether one's own room can have an AI agent of its own that answers in it. Off: rooms
        // are written in by people and workflows, and AI answers come from workflows
        'agents' => (bool) env('CHAT_AGENTS', false),
    ],

    'workflows' => [
        // Where Telegram, LINE and other senders reach /hooks/* from outside, e.g. an
        // ngrok address; empty when nothing outside can, and bots are asked instead
        'public_url' => env('WORKFLOWS_PUBLIC_URL'),
        // How long what happened is kept, in days: runs that have ended (with
        // their steps, logs and sends), what came in by webhook, who changed what
        'keep_runs_days' => (int) env('WORKFLOWS_KEEP_RUNS_DAYS', 30),
        'keep_events_days' => (int) env('WORKFLOWS_KEEP_EVENTS_DAYS', 14),
        'keep_audit_days' => (int) env('WORKFLOWS_KEEP_AUDIT_DAYS', 365),
    ],

    'collab' => [
        // The collaboration server (collab/server.mjs), as the app reaches it; empty turns live editing off
        'url' => env('COLLAB_URL'),
        // Shared by the app and that server, for the calls between them
        'secret' => env('COLLAB_SECRET'),
    ],

    'serpapi' => [
        // SerpAPI (serpapi.com), for Google's opening hours and ratings on the Maps demo;
        // empty turns place details off. Used from the server only -- never sent to a browser
        'key' => env('SERPAPI_KEY'),
    ],

    'code' => [
        // The code runner (docker/code), where a workflow's "Run code" step runs: private on the compose network
        'url' => env('CODE_URL', 'http://code:3000'),
    ],

    'python' => [
        // The Python runner (docker/python): on the compose network `sandbox` alone
        'url' => env('PYTHON_URL', 'http://python:3000'),
    ],

    'dino' => [
        // The picture model (docker/dino, from docker/dino/compose.yml), which says how
        // pictures look for "Find similar" in the Drive; empty turns that off
        'url' => env('DINO_URL'),
    ],

    'cutout' => [
        // The cut-out model (docker/cutout, from docker/cutout/compose.yml), which says what to keep
        // of a photo for "Remove background" in the photo editor; empty turns that off
        'url' => env('CUTOUT_URL'),
    ],

    'whisper' => [
        // Speech-to-text (docker/whisper, from docker/whisper/compose.yml), which transcribes the
        // Drive's recordings; empty turns that off
        'url' => env('WHISPER_URL'),
        // What it listens for: a language code (th, en) or auto, to tell by itself
        'language' => env('WHISPER_LANGUAGE', 'auto'),
    ],

    'ocr' => [
        // The text reader (docker/ocr, from docker/ocr/compose.yml): Tesseract and poppler,
        // which read the words in pictures and PDFs; empty turns that off
        'url' => env('OCR_URL'),
    ],

    'office' => [
        // LibreOffice headless (docker/office): makes Numbers, xlsb and other spreadsheets PhpSpreadsheet
        // can't read into an xlsx it can; empty leaves those files unread
        'url' => env('OFFICE_URL'),
    ],

    'video' => [
        // The video downloader (docker/video, from docker/video/compose.yml): yt-dlp and ffmpeg, which
        // save a video from a link into the Drive, from the Lab's Videos tab; empty turns that off
        'url' => env('VIDEO_URL'),
    ],

    'arduino' => [
        // The Arduino compiler (docker/arduino, from docker/arduino/compose.yml): arduino-cli with the AVR
        // core, which makes a sketch into the program the board simulator runs; empty turns that off
        'url' => env('ARDUINO_URL'),
    ],

    'media' => [
        // The video service (docker/media): ffmpeg reading Drive videos, drawing their frames and making
        // the video editor's edits, private on the compose network
        'url' => env('MEDIA_URL', 'http://media:3000'),
    ],

    'android' => [
        // The Android devices' service (docker/android, from docker/android/compose.yml): adb for the phones and
        // tablets on this machine's USB or Wi-Fi, which device checks are done on; empty means there are none
        'url' => env('ANDROID_URL'),
    ],

    'tts' => [
        // Text-to-speech (docker/tts, from docker/tts/compose.yml): Thai, English and both, in copied voices
        // or Kokoro's own; empty turns speech off
        'url' => env('TTS_URL'),
        // Where a recorded sentence is checked (#87): "checks", with transcribing and the browser checks, so the GPU
        // takes one speech job at a time -- but behind a check run under way; "default", the general worker, at once
        'check_queue' => env('VOICE_CHECK_QUEUE', 'checks'),
    ],

    'layout' => [
        // The document reader (docker/layout, from docker/layout/compose.yml): each way of reading a page's
        // layout on its own, for the Lab's Documents tab; empty turns live reading off
        'url' => env('LAYOUT_URL'),
        // The test run's example pages and every method's results, kept by `php artisan lab:documents`
        'examples' => env('LAYOUT_EXAMPLES', storage_path('app/lab/documents')),
    ],

    'chrome' => [
        // The PDF printer (docker/chrome), private on the compose network
        'url' => env('CHROME_URL', 'http://chrome:3000'),
        // The app as the printer reaches it: `web`, not APP_URL, which is the
        // address a person's browser uses and may not resolve in a container
        'origin' => env('CHROME_APP_ORIGIN', 'http://web:8080'),
        // ...and the built app there (`web.` is no dev host, QuietOutside):
        // what a robot program is judged on, ready at once, never compiling
        'built_origin' => env('CHROME_BUILT_ORIGIN', 'http://web.:8080'),
    ],

];
