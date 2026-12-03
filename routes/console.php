<?php

use App\Events\AppUpdated;
use App\Jobs\MakeVideoPoster;
use App\Jobs\ReadKnowledge;
use App\Models\Design\Design;
use App\Models\Drive\DriveFile;
use App\Models\Knowledge\KnowledgeBase;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Ai\ModelWatch;
use App\Support\Browser\SuiteRun;
use App\Support\Design\DesignRender;
use App\Support\Dino\Dino;
use App\Support\Drive\PictureLooks;
use App\Support\Drive\PlayableCopy;
use App\Support\Drive\Thumbnails;
use App\Support\Drive\VideoMp4;
use App\Support\Exercise\FromQuiz;
use App\Support\Layout\Examples;
use App\Support\Live\Collab;
use App\Support\Media\Media;
use App\Support\Planner\Publishing;
use App\Support\Things\ThingAlerts;
use App\Support\Things\ThingHistory;
use App\Support\Voice\Voices;
use App\Support\Workflow\Engine;
use App\Support\Workflow\Health;
use App\Support\Workflow\Inbound\MailPoll;
use App\Support\Workflow\Inbound\Schedules;
use App\Support\Workflow\Inbound\TelegramPoll;
use App\Support\Workflow\Listeners;
use App\Support\Workflow\Retention;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Who runs the app itself: they see what is about the app, such as its own test runs
Artisan::command('users:admin {email} {--off}', function (string $email) {
    $user = User::where('email', $email)->first();

    if ($user === null) {
        $this->error("No one signs in as {$email}");

        return 1;
    }

    $user->forceFill(['is_admin' => ! $this->option('off')])->save();
    $this->info($user->is_admin ? "{$email} is an admin" : "{$email} is no longer an admin");
})->purpose('Make someone an admin of the app, or no longer one with --off');

// Browser checks that run by themselves, when their time has come
Artisan::command('browser-checks:due', function () {
    $started = SuiteRun::due();

    if ($started > 0) {
        $this->info("{$started} suites of browser checks started");
    }
})->purpose('Start the browser check suites whose timetable says it is time');

Schedule::command('browser-checks:due')->everyMinute()->withoutOverlapping();

// Planned posts whose time has come, handed to their project's workflows (#198);
// those a platform never answered for within the hour, counted as failed there
Artisan::command('planner:due', function () {
    $handed = Publishing::due();
    $givenUp = Publishing::giveUp();

    if ($handed + $givenUp > 0) {
        $this->info("{$handed} posts handed over, {$givenUp} given up on");
    }
})->purpose('Publish the planned posts whose time has come');

Schedule::command('planner:due')->everyMinute()->withoutOverlapping();

// Workflow steps a dead worker or a lost job left behind: handed on, woken, or settled
Artisan::command('workflows:recover', function () {
    $done = Engine::recover();

    if (array_sum($done) > 0) {
        $this->info(collect($done)->map(fn (int $count, string $what) => "{$what}: {$count}")->implode(', '));
    }
})->purpose('Put right the workflow steps a dead worker or a lost job left behind');

Schedule::command('workflows:recover')->everyMinute()->withoutOverlapping();

// Things' alerts (#173): one that has lasted its minutes, a thing gone quiet
Artisan::command('things:alerts', function () {
    ThingAlerts::sweep();
})->purpose('Check every thing\'s alerts: those that have lasted their minutes, things gone offline');

Schedule::command('things:alerts')->everyMinute()->withoutOverlapping();

// Things' readings kept for their days, then let go (#173)
Artisan::command('things:prune-history', function () {
    $this->info(ThingHistory::prune().' minutes let go');
})->purpose('Let go of things\' readings older than each thing keeps them');

Schedule::command('things:prune-history')->dailyAt('03:50')->withoutOverlapping();

// What is old is let go: ended runs, webhook records, who changed what
Artisan::command('workflows:prune', function () {
    $gone = Retention::prune();
    $this->info(collect($gone)->map(fn (int $count, string $what) => "{$what}: {$count}")->implode(', '));
})->purpose('Delete workflow runs, webhook records and audit entries older than they are kept for');

Schedule::command('workflows:prune')->dailyAt('03:30')->withoutOverlapping();

// A file deleted waits in the trash, then goes for good, one by one so its bytes go with it
Artisan::command('drive:empty-trash', function () {
    $count = 0;

    DriveFile::onlyTrashed()
        ->where('deleted_at', '<', now()->subDays(DriveFile::TRASH_DAYS))
        ->each(function (DriveFile $file) use (&$count) {
            $file->forceDelete();
            $count++;
        });

    $this->info("{$count} files let go of");
})->purpose('Delete for good the Drive files that have waited in the trash long enough');

Schedule::command('drive:empty-trash')->dailyAt('03:45')->withoutOverlapping();

// A browser check that was only a try is kept an hour after it ends, for whoever is looking at it
Artisan::command('checks:forget-tries', function () {
    $this->info(SuiteRun::forgetTries().' tries taken away');
})->purpose('Delete browser check runs that were only a try, once they have been over a while');

Schedule::command('checks:forget-tries')->everyFifteenMinutes()->withoutOverlapping();

// What knowledge bases read is read again, keeping the passages that have not changed
Artisan::command('knowledge:read', function () {
    $bases = KnowledgeBase::query()->where('state', '!=', KnowledgeBase::READING)->pluck('id');
    $bases->each(fn (int $id) => ReadKnowledge::dispatch($id));
    $this->info("{$bases->count()} knowledge bases to read");
})->purpose('Read every knowledge base\'s notes, tables and files again');

Schedule::command('knowledge:read')->hourly()->withoutOverlapping();

// Models a host stopped offering -- a free one taken away -- told of before something fails on them
Artisan::command('ai:models', function () {
    $told = ModelWatch::run();

    if ($told > 0) {
        $this->info("{$told} told of a model gone");
    }
})->purpose('Tell of agents, steps and chats whose AI model is no longer offered');

Schedule::command('ai:models')->hourly()->withoutOverlapping();

// How the workflows have been doing, for whoever runs the app
Artisan::command('workflows:health {--hours=24}', function () {
    $health = Health::of(null, (int) $this->option('hours'));
    $ms = fn (?int $value) => $value === null ? '-' : ($value < 1000 ? "{$value} ms" : round($value / 1000, 1).' s');

    $this->table(['', ''], [
        ['Runs', "{$health['runs']['total']} ({$health['runs']['succeeded']} succeeded, {$health['runs']['failed']} failed, {$health['runs']['cancelled']} cancelled)"],
        ['Going / waiting now', "{$health['runs']['going']} / {$health['runs']['waiting']}"],
        ['Run time p50 / p95', $ms($health['duration_ms']['p50']).' / '.$ms($health['duration_ms']['p95'])],
        ['Wait for a worker p50 / p95', $ms($health['queue_ms']['p50']).' / '.$ms($health['queue_ms']['p95'])],
        ['Steps tried again', (string) $health['retried']],
        ['Sends that may not have gone out', (string) $health['unsure']],
        ['Stuck now', (string) $health['stuck']],
    ]);

    foreach ($health['failures'] as $failure) {
        $this->line("  failed: {$failure['title']} ({$failure['run']}): {$failure['error']}");
    }
})->purpose('Show how workflow runs have been doing');

// Schedules that are due start their runs; once a minute, as cron would
Artisan::command('workflows:schedules', function () {
    Schedules::tick();
})->purpose('Start the workflow runs whose schedule is due this minute');

Schedule::command('workflows:schedules')->everyMinute()->withoutOverlapping();

// Bots set to "poll" are asked for their messages every few seconds, for most of each minute
Artisan::command('workflows:telegram-poll {--seconds=55}', function () {
    $until = now()->addSeconds((int) $this->option('seconds'));

    // Nothing listens for a bot: nothing to ask, until next minute
    if (Listeners::forKind('telegram')->isEmpty()) {
        return;
    }

    do {
        TelegramPoll::once();
        sleep(3);
    } while (now()->lt($until));
})->purpose('Ask Telegram for the messages of bots that are polled, for workflows');

Schedule::command('workflows:telegram-poll')->everyMinute()->withoutOverlapping()->runInBackground();

// The mailboxes "An email comes in" waits on, asked once a minute
Artisan::command('workflows:mail-poll', function () {
    if (Listeners::forKind('mail')->isNotEmpty()) {
        MailPoll::once();
    }
})->purpose('Ask the mailboxes workflows wait on for the mail that came');

Schedule::command('workflows:mail-poll')->everyMinute()->withoutOverlapping()->runInBackground();

// The Drive's WebM videos made MP4, each in place (VideoMp4) -- those put in
// before it was done as they come in, or whose making failed then.
Artisan::command('drive:videos-to-mp4 {--limit=0 : At most this many} {--dry : Only say what would be}', function () {
    $files = DriveFile::query()->where('kind', 'video')->where('mime', 'video/webm')->orderBy('id');
    $limit = (int) $this->option('limit');

    if ($limit > 0) {
        $files->limit($limit);
    }

    $done = 0;
    $failed = 0;

    foreach ($files->get() as $file) {
        $this->line("{$file->ref_id}  {$file->name}  ".round($file->size / 1024).' KB');

        if ($this->option('dry')) {
            continue;
        }

        try {
            $size = VideoMp4::make($file);
        } catch (Throwable $e) {
            $failed++;
            $this->error("  not made MP4: {$e->getMessage()}");

            continue;
        }

        $done++;
        $this->info('  now MP4, '.round($size / 1024).' KB');
    }

    $this->info("{$done} made MP4".($failed ? ", {$failed} not" : '').'.');
})->purpose('Make the Drive\'s WebM videos MP4, in place');

// A copy every browser plays (PlayableCopy) for the Drive's videos that want
// one -- those put in before copies were made, or whose making failed. Each
// is made here, one after another, rather than queued.
Artisan::command('drive:playable-copies {--limit=0 : At most this many} {--dry : Only say what would be} {--again : Those with a copy too}', function () {
    $files = DriveFile::query()->where('kind', 'video')
        ->when(! $this->option('again'), fn ($files) => $files->where(fn ($none) => $none->whereNull('play_state')->orWhere('play_state', PlayableCopy::FAILED)))
        ->orderBy('id');
    $limit = (int) $this->option('limit');
    $done = 0;
    $failed = 0;

    foreach ($files->lazyById() as $file) {
        if (! PlayableCopy::wanted($file)) {
            continue;
        }

        $this->line("{$file->ref_id}  {$file->name}  ".round($file->size / 1024).' KB');

        if ($this->option('dry')) {
            continue;
        }

        try {
            PlayableCopy::make($file);
            $done++;
            $this->info('  copy made');
        } catch (Throwable $e) {
            $failed++;
            $this->error("  not made: {$e->getMessage()}");
        }

        if ($limit > 0 && $done + $failed >= $limit) {
            break;
        }
    }

    $this->info("{$done} copies made".($failed ? ", {$failed} not" : '').'.');
})->purpose('Give the Drive\'s videos that some browsers can\'t show a copy that they can');

// The Drive's videos given their posters by themselves -- those put in before
// posters were made, and new ones nobody has opened the Drive on yet: a batch
// at a time on the media queue (MakeVideoPoster), newest first, so the
// service is never kept from an edit for long. One whose poster could not be
// made waits a day before it is tried again.
Artisan::command('drive:posters {--limit=60 : At most this many each run} {--dry : Only count them}', function () {
    $limit = max(1, (int) $this->option('limit'));
    $queued = 0;
    $waiting = 0;

    foreach (DriveFile::query()->where('kind', 'video')->lazyByIdDesc(200) as $file) {
        if (Media::hasPoster($file) || Cache::has(MakeVideoPoster::failedKey($file))) {
            continue;
        }

        $waiting++;

        if (! $this->option('dry') && $queued < $limit) {
            MakeVideoPoster::dispatch($file->id);
            $queued++;
        }
    }

    $this->info($this->option('dry') ? "{$waiting} videos without a poster." : "{$queued} posters asked for; {$waiting} videos were without one.");
})->purpose('Make posters for the Drive\'s videos that have none, a batch at a time');

Schedule::command('drive:posters')->everyTenMinutes()->withoutOverlapping();

// How large the Drive's pictures are, for those put in before it was kept
// with them (DriveFile's saving hook): only the start of each file is read.
Artisan::command('drive:picture-sizes', function () {
    $known = 0;
    $unread = 0;

    foreach (DriveFile::withTrashed()->where('kind', 'image')->whereNull('width')->lazyById(200) as $file) {
        $size = rescue(fn () => Thumbnails::sizeOf($file), report: false);

        if ($size === null) {
            $unread++;

            continue;
        }

        // Nothing about the file changed: not an edit, and no list is told
        DriveFile::withTrashed()->whereKey($file->id)->toBase()->update(['width' => $size[0], 'height' => $size[1]]);
        $known++;
    }

    $this->info("{$known} pictures' sizes kept; {$unread} have none to read (a drawing, or not a picture after all).");
})->purpose('Keep how large the Drive\'s pictures are, for those that came before it was');

// Designs' list pictures taken again by the renderer (DesignRender::LIST),
// framed round all of each as first seen: for pictures kept before they
// were framed, and designs made over MCP that were never opened.
Artisan::command('designs:pictures {--missing : Only those with none} {--project= : One project\'s, by ref_id} {--limit=0 : At most this many}', function () {
    $designs = Design::query()->orderBy('id')
        ->when($this->option('missing'), fn ($query) => $query->whereNull('preview'))
        ->when($this->option('project'), fn ($query, $ref) => $query->whereHas('project', fn ($project) => $project->where('ref_id', $ref)));
    $limit = (int) $this->option('limit');

    if ($limit > 0) {
        $designs->limit($limit);
    }

    $done = 0;
    $failed = 0;

    // One at a time: each is a page in the one Chrome
    foreach ($designs->get() as $design) {
        try {
            // A new picture isn't a change to it: its place in "newest first" stays
            $design->timestamps = false;
            $design->forceFill(['preview' => DesignRender::listPicture($design, $design->creator)])->save();
            $done++;
            $this->line("{$design->ref_id}  {$design->title}");
        } catch (Throwable $e) {
            $failed++;
            $this->error("{$design->ref_id}  {$design->title}: {$e->getMessage()}");
        }
    }

    $this->info("{$done} pictured".($failed ? ", {$failed} not" : '').'.');
})->purpose('Take designs\' list pictures again, framed round all of each');

// The Drive's pictures given their vectors for "Find similar" (PictureLooks):
// those put in before the picture model was there, or while it was down
Artisan::command('drive:picture-vectors {--again : Those that have one too} {--limit=0 : At most this many}', function () {
    if (! Dino::on()) {
        $this->error('The picture model is not set up here: DINO_URL is empty (see docker/dino/compose.yml).');

        return 1;
    }

    $files = DriveFile::query()->where('kind', 'image')->whereNot('mime', 'image/svg+xml')->orderBy('id')
        ->when(! $this->option('again'), fn ($files) => $files->whereDoesntHave('pictureVector'));
    $limit = (int) $this->option('limit');

    if ($limit > 0) {
        $files->limit($limit);
    }

    $seen = 0;
    $kept = 0;

    foreach ($files->get()->chunk(Dino::AT_ONCE) as $some) {
        $seen += $some->count();
        $kept += PictureLooks::make($some);
        $this->line("{$seen} looked at, {$kept} kept");
    }

    $this->info("{$kept} of {$seen} pictures given a vector.");
})->purpose('Give the Drive\'s pictures their vectors, for Find similar');

// Every open page told that Zyrenn was built again (bin/deploy runs it after
// the build): a page of an older build reloads itself at a quiet moment
Artisan::command('app:updated', function () {
    $build = Collab::build();

    if ($build === null) {
        $this->error('Nothing is built (no public/build/manifest.json): no page was told.');

        return 1;
    }

    try {
        broadcast(new AppUpdated($build));
    } catch (Throwable $e) {
        $this->error("Open pages were not told: {$e->getMessage()}");

        return 1;
    }

    $this->info("Open pages told that build {$build} is out; older ones reload when quiet.");
})->purpose('Tell every open page that Zyrenn was updated, so older ones reload');

// Keeps a run of the document-layout test (#86) for the Lab's Documents tab: its manifest, its pages, each
// method's results and the scores, copied from the folder docker/layout/run.py and score.py wrote to
Artisan::command('lab:documents {from : The folder holding manifest.json, set/ and results/}', function () {
    $given = $this->argument('from');
    $from = rtrim(is_string($given) ? $given : '', '/');

    foreach (['manifest.json', 'set', 'results/scores.json'] as $needed) {
        if (! File::exists("$from/$needed")) {
            $this->error("$from has no $needed");

            return 1;
        }
    }

    $to = Examples::dir();
    File::deleteDirectory($to);
    File::ensureDirectoryExists("$to/results");
    File::copy("$from/manifest.json", "$to/manifest.json");
    File::copyDirectory("$from/set", "$to/set");
    File::copy("$from/results/scores.json", "$to/results/scores.json");

    foreach (File::directories("$from/results") as $dir) {
        File::copyDirectory($dir, "$to/results/".basename($dir));
    }

    $this->info(count(Examples::pages()).' pages and '.count(Examples::methods())." methods kept in $to");
})->purpose("Keep a document-layout test run's pages and results for the Lab");

// Each voice set to learn at night (#87) starts at its hour and stops at its morning's; one at a time on the GPU,
// so a second voice due the same minute waits for the next night
Artisan::command('voices:nightly', function () {
    foreach (Voices::dueTonight() as $voice) {
        try {
            Voices::train($voice, Voices::endOfNight($voice));
            $this->info("{$voice->name} is learning until ".Voices::endOfNight($voice)->format('H:i'));
        } catch (Throwable $e) {
            $this->warn("{$voice->name}: {$e->getMessage()}");
        }
    }
})->purpose('Start the voices due to learn tonight');
Schedule::command('voices:nightly')->everyMinute()->withoutOverlapping();

// Quizzes in notes made exercises of the Exercises app, each in its note's
// place as an ```exercise block (FromQuiz): by the note's own hands -- its
// writer, or for a project's note the one who made it while still able to
// change it, else an owner. Only the projects and people named are looked at.
Artisan::command('notes:quizzes-to-exercises {--project=* : A project\'s notes, by ref_id} {--user=* : A person\'s own notes, by email} {--note= : One note of those, by ref_id} {--dry : Only say what would be}', function () {
    $projects = Project::query()->whereIn('ref_id', (array) $this->option('project'))->pluck('id');
    $users = User::query()->whereIn('email', (array) $this->option('user'))->pluck('id');

    if ($projects->isEmpty() && $users->isEmpty()) {
        $this->error('Name the projects (--project) or people (--user) whose notes to look at.');

        return 1;
    }

    $notes = Note::query()
        ->where(fn ($whose) => $whose->whereIn('project_id', $projects)->orWhereIn('user_id', $users))
        ->when($this->option('note'), fn ($notes, $ref) => $notes->where('ref_id', $ref))
        ->with(['project', 'user'])
        ->orderBy('id');
    $made = 0;

    foreach ($notes->lazyById() as $note) {
        $writer = $note->created_by ? User::find($note->created_by) : null;
        $by = $note->project === null
            ? $note->user
            : (in_array($writer ? $note->project->roleOf($writer) : null, [Project::OWNER, Project::EDITOR], true)
                ? $writer
                : $note->project->members()->wherePivot('role', Project::OWNER)->first());

        if ($by === null) {
            $this->error("{$note->ref_id}  {$note->title}: no one to make it as");

            continue;
        }

        try {
            foreach (FromQuiz::note($note, $by, (bool) $this->option('dry')) as $one) {
                $made++;
                $this->line("{$note->ref_id}  {$note->title}  →  {$one['title']} ({$one['questions']} questions)".($one['ref_id'] ? "  {$one['ref_id']}" : ''));
            }
        } catch (Throwable $e) {
            $this->error("{$note->ref_id}  {$note->title}: {$e->getMessage()}");
        }
    }

    $this->info(($this->option('dry') ? 'Would make ' : 'Made ').$made.' exercises.');
})->purpose('Make the quizzes in named projects\' and people\'s notes exercises, each put in its note in the quiz\'s place');
