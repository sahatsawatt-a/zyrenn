<?php

namespace App\Mcp\Tools\Notes;

use App\Mcp\Tools\NoteTool;
use App\Models\Note\Note;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\PageLinks;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Create a note, its whole body as Markdown in one call: {"title": "Menu", "markdown": "# Drinks\n\n- Tea"}.
Later changes go through edit-note, which sends only what changes. Content is Markdown: headings, lists, "- [ ]" to-dos, > quotes, GFM tables, ```code,
$…$ inline math and $$ … $$ math blocks (LaTeX), ":::callout 💡 … :::" callouts (a colour last on the line for its background: gray, blue, green, yellow, orange, red, purple, pink), ":::reveal Answer …
:::" for something kept out of sight until it is clicked, and "<!-- pagebreak -->" on a line of its
own to start a new page in the PDF. Images go in as ![alt](url) on their own line -- upload the picture
with upload-file (or request-upload) first and use the "markdown" line it returns. A video from the
Drive goes in as <video src="/drive/files/<ref_id>" title="its caption"></video> on a line of its own
(![alt](url) makes a picture, even of a video file). Several pictures shown one at a time, slid
across -- a carousel -- go in as ":::carousel", a line each of ![caption](url) or <video src="…"
title="…"></video>, then ":::"; use one for a run of two or more pictures. A YouTube link on a
line of its own (youtube.com/watch?v=…, youtu.be/…, /shorts/…; "&t=90s" to start there) is a player;
![caption](youtube link) gives it a caption.

Links: [[Title]] links to another page of the same owner by its title -- no address needed;
[[Title|shown words]] shows other words, and [[board:Title]], [[table:Title]] or [[trip:Title]] link a
page that is not a note. A [[Title]] for a note not made yet connects by itself when a note of that
title is made or renamed, so notes linking to each other can be made in any order; one for a board,
table or trip connects when the note is next saved.

Words to show in several notes and change in one place are a synced block: ":::synced", the words, ":::"
makes one, and get-note then gives its ref_id. ":::synced <ref_id>" and ":::" shows it in another note.
Change its words with edit-note at that ref_id, never in a note that shows it.

Fences a note draws, each a ``` block of lines:
- ```mermaid: a diagram.
- ```circuit: its parts, one to a line as "NAME: [what] [value]" ("R1: 10k", "D1: led red", "Q1: npn
  BC547", "V1: 9V"), then its wires as ends joined by "--": a pin ("Q1.b"), a two-pin part run through
  from its first pin to its second, or a net ("gnd", "3V3"): "V1 -- R1 -- D1 -- V1", "U1: esp32",
  "U1.GPIO4 -- S1.DATA"; a chip of your own lists its pins: "U2: chip 74HC595 [SER, CLK | QA, QB]". A
  line "values" works it out at DC and writes each wire's voltage and each part's current, marking a
  part driven past its rating ("R1: 100 1W", "D1: led red 30mA"; else 0.25 W and 20 mA); "values
  hidden" keeps them back until the reader clicks Values.
- ```plot: "t = 0 to 5" (along the bottom), "R = 1 from 0.2 to 5" (a slider), "C = 1" (fixed), a curve
  per line as "V(t) = 5 * (1 - exp(-t / (R * C)))", and "title: ", "x: Time (s)", "y: Volts, 0 to 6".
  Or a table's columns: "table: Its title", "x: A column", "y: Another, And another".
- ```timing: a line per signal as "NAME: steps", a character a step: 0 low, 1 high, "." the same, p a
  clock pulse (n one that starts low), x unknown, z let go, = a value named in order after "|"
  ("MOSI: x=.=.x | D7 | D6"); "title: ..." and "mark: 2 start, 10 stop" on lines of their own.
- ```trip: "ref: <a trip's ref_id>" and "day: all" (the whole trip) or "day: <a day's id>".
- ```table: one of the same owner's Tables, shown live: "table: <its title or ref_id>", "view: " table,
  gallery, board, calendar, chart or map, and as wanted "columns: A, B" (labels, in order), "sort: -A"
  ("-" for largest first), "rows: 20"; a gallery or board or calendar its "title: " column, a gallery its
  "picture: ", a board "group: " (a choice column), a calendar "date: "; a chart "x: " (along the bottom),
  "y: A, B" (numbers), "chart: " bar, line or pie, "sum: " sum, avg or count. Keep data in a table and show it
  so, rather than writing a Markdown table into the note.
- ```map: "name: ", "address: ", "lat: ", "lng: " (and "zoom: " 1 to 20, or "saved: <a saved place's
  ref_id>" to show that place as it is now).
- ```link: "url: " and "title: ", shown as a card with its page's title and picture.
- ```model: a 3D model from the Drive, to turn: "file: /drive/files/<ref_id>", "name: <its file name>"
  (STL, GLB, glTF, OBJ, 3MF or PLY; the name says which), and "color: #rrggbb" for one without colours
  of its own. Upload the file first (upload-file or request-upload). Or "design: <a design's ref_id>"
  and "name: <its title>": one of the same owner's designs, built as it is now.
- ```part: a part from the Parts page -- its 3D, shown working (a knob turned, a bulb lit, a servo
  swung), and what it is rated for: "part: bb_servo", and "value: 10k" for one of its kinds. Its key
  is the Parts page address's last part (/parts/bb_led, /parts/system:display_5161as).
- Questions to answer (a quiz, "check yourself") are an exercise: make one with create-exercise and
  put its fence below in the note. An older ```quiz fence still shows, but write new ones as exercises.
- ```exercise: one of the Exercises app's (create-exercise), done in the note and checked by the app,
  each try kept: "ref: <ref_id>", and "title: <its title>" for whoever reads the Markdown.
- ```song: one of the Music app's songs (create-song), played in the note: "ref: <ref_id>", and
  "title: <its title>" for whoever reads the Markdown.
- ```toc: the note's headings, listed as they are now, each going to its heading. Holds only which
  levels to show: "levels: 1-3" or "levels: 1,3" (1-3 when left out). Never write the headings in it.
TEXT)]
class CreateNote extends NoteTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'title' => $schema->string()->max(255)->description('The note title.')->required(),
            'markdown' => $schema->string()->description('The note body as Markdown. To show a picture, put the "markdown" line from upload-file on its own line.'),
            'is_wide' => $schema->boolean()->description('Use the full-width page layout.'),
            'folder' => $this->folderArgument($schema, 'Folder to create the note in; folders that don\'t exist yet are created.'),
        ];
    }

    public function handle(Request $request): ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'markdown' => ['nullable', 'string', 'max:500000'],
            'is_wide' => ['nullable', 'boolean'],
            'folder' => ['nullable', 'string', 'max:1000'],
        ]);

        $note = (new Note([
            'title' => $validated['title'],
            'content' => isset($validated['markdown']) ? TiptapMarkdown::toDoc($validated['markdown']) : null,
            'is_wide' => $validated['is_wide'] ?? false,
        ]))->ownedBy($owner, $user);
        $note->folder_id = $this->ensureFolderAt($owner, $validated['folder'] ?? '', $user)?->id;
        $note->save();

        return Response::structured($this->answer($note->refresh(), PageLinks::report($note->content)));
    }
}
