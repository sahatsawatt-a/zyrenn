# Code map

Where each part of Zyrenn lives. The parts and their codes (CMP-n, CAP-n) are
the product tree kept in the app itself: project **ZyrenN**, Product page (or
`get-product` over MCP). Read the tree for what a part does and what a change
to it reaches; read this for where its code is.

Each feature keeps the same shape front and back:

| Layer                      | Where                                                                    |
| -------------------------- | ------------------------------------------------------------------------ |
| Routes                     | `routes/features/{feature}.php`, required from `routes/web.php`          |
| Controllers                | `app/Http/Controllers/{Feature}/`                                        |
| Models                     | `app/Models/{Feature}/`                                                  |
| Logic                      | `app/Support/{Feature}/`                                                 |
| MCP tools                  | `app/Mcp/Tools/{Feature}/`, base class `app/Mcp/Tools/{Feature}Tool.php` |
| Pages (Inertia)            | `resources/js/pages/{feature}/`                                          |
| Components and composables | `resources/js/features/{feature}/`                                       |
| PHP tests                  | `tests/Feature/{Feature}*Test.php`, `tests/Unit/`                        |
| Browser suites             | `tests/e2e/{feature}*.mjs` (rules: `tests/README.md`)                    |

## Features

### Notes (CMP-1)

- **Backend:**
    - `Http/Controllers/Note`
    - `Models/Note`
    - `Support/Note` (blocks: `NoteBlocks` the kinds and ids kept in step with note-blocks.json, its parts in `Note/Blocks/` -- `ReadsBlocks` (outline, found, find, section), `EditsBlocks` (apply by id), `ComparesVersions` (same, changes); PDF, Markdown export, page links, YouTube, tables shown in a note: `NoteTables`; a ```model goes out as its picture and its file; `NoteBlocks::changes` what changed between versions, by block id, and `NoteBlocks::same` a save that only fills in the editor's defaults, which the collaboration server's keeping ignores; versions say who saved them and how, `NoteVersion::VIAS` set through Laravel Context, and MCP's get-note `since`, `list-note-versions` and `base` read them in `Mcp/Tools/NoteTool`; `InsideBlocks` a table's rows and cells and words in a block, sent to the live copy as that block replaced; `NoteBlocks::found` where words are; `PageLinks::connectWaiting` links made before their note; edit-notes shares edit-note's `planEdit`/`writeEdit`; `NoteOrder` a folder's notes in an order of their own (notes.position), set by dragging in the list (`composables/useOwnOrder.ts`, the "Own order" sort in `BrowsesFolders`) or set-note-order, with previous/next on each note (`NoteSequence.vue`))
- **Frontend:** `pages/notes`, `features/notes` (editor, nodes, diagram blocks: `plot/`, `timing/`, `lib/`; 3D models: `ModelBlock.vue`, `lib/model.ts`)
    - what a page loads up front: every block's node and its wrapper are there from the start (the editor and the co-edited document need the schema), and what is heavy comes with the first block that shows it: `components/PartBlock.vue` -> `PartBlockBody.vue` (every part's record, the 3D), `CircuitBlock.vue` -> `lib/circuitEngine.ts` (symbols, solving), BoardBlock's frame names (`boards/model/items`) with the board, the photo and media editors, `ExerciseRunner`, the table views; `components/TiptapEditorLater.ts` the editor itself, for pages that show a note's text now and then (a chat's AI answer, a ticket's description). KaTeX stays in the editor's chunk: `@tiptap/extension-mathematics` draws with it synchronously
    - a live value's formula (`components/FormulaChip.vue`) in the shared formula box: `components/NoteValueBox.vue` (the owner's tables and trips from `Http/Controllers/Note/NoteValueNamesController`, what it comes to from `NoteValueController`, built a step at a time), its titles, columns, trip parts and slips `lib/valueBox.ts`
    - one note as Markdown: `Http/Controllers/Note/NoteMarkdownController`, `NoteExport::one` (a folder's export of one note: the `.md` alone, or the zip when something was packed)
    - one note as Word: `Http/Controllers/Note/NoteWordController`, `Support/Note/NoteDocx` (Office Open XML written by hand from `NoteExport::portable`, the same portable note the Markdown is written from, its packed pictures inside)
    - a table of contents, ```toc: `components/TocBlock.vue`, `lib/toc.ts` (the fence holds only `levels:`, so a page from before it shows code and loses nothing; headings get their address in `nodes/BlockAnchors.ts`); leaving the app, `Support/Note/NoteToc` writes it out as a list (`NoteExport`, `NoteText`)
    - maths: `@tiptap/extension-mathematics` drawn by KaTeX, edited in `components/MathPopover.vue`, its Symbols palette from `lib/mathPalette.ts` (`putIn`: a template's first empty box takes what was selected and the cursor); suite `tests/e2e/note-math-palette.mjs`
    - callouts: `nodes/CalloutNode.ts`, their emoji and colour `components/CalloutPicker.vue` (the grid is shared, `components/common/EmojiGrid.vue`; its emoji and search in `components/common/emoji.ts`, the list `emoji.json` written by `bin/emoji-list` from emojibase-data), tones in `resources/css/typography.css`

### Boards (CMP-2)

- **Backend:** `Http/Controllers/Board`, `Models/Board`, `Support/Board` (items, parts, labels, paths, shapes, styles, decks, render). `BoardItems` holds the kinds and their words; its work is in `Items/`: `FillsItems` (an item from what MCP sends, step by step), `StartsBlank` (what each kind starts as, and `PLAIN`), `DrawsInk` (pencil and paths), `ActsInPlay` (Play actions, screens and tables), `WritesSpecs` (an item back as MCP reads it), `ChangesItems` (changes, ids, deletions, frame order), `ChecksSpecs` (ids, references, symbols, labels that overflow)
- **Frontend:** `pages/boards`, `features/boards` -- see below

### Prototypes

- **Backend:**
    - `Http/Controllers/Board/Prototype{,Comment,Play}Controller.php` (list, make with starter screens, its page at /prototypes/{ref}, device and start, Play; comments; plays), `Models/Prototype`
    - a board with `kind` = prototype and `boards.prototype` {device, start}
    - `routes/features/prototypes.php`, project only
- **Frontend:**
    - `pages/prototypes` (Index, Play), `features/prototypes` (devices, PrototypeBar; `play/` the screen (ScreenView, PlayScreen), its bar, `engine.ts` for what actions do, `data.ts` for its tables in Play (a play's copy, row cards, {name}, saving) and `navigation.ts` for links, back and the address; ScreenFeedback and PlaysPanel for comments and plays)
    - `lib/pageSteps.ts` hands Back steps to a page before Inertia remounts it
    - drawn and edited on the board engine

### Tables (CMP-5)

- **Backend:** `Http/Controllers/Table`, `Models/Table`, `Support/Table` (each person's view of a table: `TableLooks`; its colour rules: `TableFormats`, which only keeps them; its saved views: `SavedViews`, `Models/Table/TableSavedView`, `Http/Controllers/Table/TableSavedViewController`)
- **Frontend:** `pages/tables`, `features/tables`; `features/tables/views` the gallery, board, calendar, chart and map, both the Tables app's tabs and a ```table block in a note (`features/notes/components/TableBlock.vue`)
    - filters: `composables/useTableFilters.ts`; any-of and groups `lib/filterGroups.ts` (`rowPasses`), one condition `components/FilterRow.vue`, the box in `TableToolbar.vue`
    - saved views: `lib/savedViews.ts`, `composables/useSavedViews.ts`, `components/SavedViews.vue` (beside the title in `pages/tables/Show.vue`, outside the fieldset that switches a viewer's controls off); a view hides columns on one screen only, `storedHidden` remembering what the table keeps
    - a column's allowed values (lowest/highest, longest, each value once): the "Allowed values" fold of `components/ColumnDialog.vue`, kept in `options_meta.limits`, checked by `Support/Table/TableLimits` for every write (grid, import, workflow, MCP) and before the grid sends (`lib/limits.ts`); a unique column's values that rows already share, or an import brings in, are kept and marked: `repeatsOf` in `lib/limits.ts`, worked out once in `composables/repeats.ts`, the marks in `GridDataRow`, the bar and "Show them" (`onlyRepeated`, applied in `useTableFilters`) in `TableWorkspace`; a copied row leaves a unique column empty; suite `tests/e2e/table-unique.mjs`
    - colour rules: `lib/formats.ts` (`formatOf` works them out, by the same `cellPasses` as a filter, `composables/filterCompare.ts`), `components/TableFormatRules.vue`, drawn by `GridDataRow` and `views/TableGridView`
    - a formula column's box: `components/FormulaEditor.vue` in `ColumnDialog` (fields as chips, formulas built from plain words, examples, suggestions and "did you mean", what it comes to on the first rows from `Http/Controllers/Table/TableFormulaPreviewController` → `Support/Table/TableFormulas::preview`, which also sends the fields, parameters and `Support/Formula/Functions::SIGNATURES`); its helpers `lib/formulaEdit.ts`; built on the shared formula box (`components/formula/FormulaBox.vue` + `lib/formulaBox.ts`: chips, suggestions, slips, the box itself, for tables, workflows, note values and exercises); names offered and "did you mean" shared with Designs' `FormulaField`: `resources/js/lib/suggest.ts` (`lang/edit.ts` passes `closestName` on); a test in plain words above that box -- rows of a name, how it is tested and against what, all or any -- `components/formula/ConditionField.vue` + `lib/conditions.ts` (rows to formula and back; what the rows can't say is left as text), for a workflow If, a Switch's ways (`NamedValues`), an exercise's Only when and true/false formula; JSON filled in as rows above its box -- a name, its kind, its value, groups and lists a step in -- `components/formula/JsonField.vue` + `JsonRowsEditor.vue` + `lib/jsonRows.ts`, for every workflow JSON setting (`SettingText`)

### Exercises

- **Backend:**
    - `Http/Controllers/Exercise` (list, page with Do it / Edit / Results, `doing` for a note's block, `pick`; tries in `ExerciseAttemptController`; a public note's in `SharedExerciseController`, checked and nothing kept; shared by a link and done by a guest or someone signed in in `ExerciseShareController`, a whole folder by one link in `ExerciseFolderShareController`; such links at the public address through `Support/PublicLink`), `Models/Exercise` (exercises, folders, `ExerciseAttempt`), `Support/Exercise` (`Questions` each kind kept, shown without its answer, drafts; `Values` numbers and names that change each try, drawn and filled in before anything else sees a question, `Maths` what its formulas add to `Support/Formula`; `Marking` checks an answer; `Blanks` fill in the blanks: `[[answer | other]]` read from its words, each blank words or a number, sent as gaps marked `blank` (never the answers), marked one by one; `PartialMarks` part of a question's points when its writer asks for it, per right choice less a penalty, a number's bands, per pair, per blank, added up in hundredths (the score column whole points, `ExerciseAttempt::earned` the rest); `Regrade` tries handed in marked again after a fix, a preview the regrade must match, what each was kept under its marks (`ExerciseAttempt::REGRADES`) to be seen and undone, many on the queue (`Jobs/RegradeExercise`, `ExerciseRegradeController`); `Attempts` a try started, answered, handed in (when its answers show, `Attempts::reveal`: as the doer picked as it started, kept in `exercise_attempts.choices`, where `Settings` "choose" lets them, else the exercise's "reveal"; a bank's "draw": `Attempts::picked` that many by its seed, kept as `choices.picked`, `asked`/`only`/`total` counting just those); `RobotQuestion` a robot challenge as a question (#165): which challenge and what of it changes, its programs kept as tries, each run in the physics by the app's Chrome (`Jobs/GradeRobotTry`: one at a time, a single-use token, `RobotGradeController` + `pages/robots/Grade.vue` the page it opens, `docker/chrome/server.mjs` `/run`), the best try what it comes to, `Attempts::judged` marking again one judged after it was handed in; `Doing` what a page doing it is sent; `Results`; `Portable` for a note's export; `Guest` who a guest is, by cookie; `FromQuiz` a note's quiz made one)
    - `routes/features/exercises.php`
    - MCP `Mcp/Tools/Exercises`
- **Frontend:**
    - `pages/exercises`
    - `features/exercises` (`ExerciseRunner` doing one (its clock `composables/useTryClock.ts`, `ExerciseTopics` how each topic went, `ExerciseTries` one's own tries), `QuestionAnswer` each kind's answer, `RobotAnswer` a robot challenge's (the `ChallengeView` to try it, programs handed in and judged, polled through `Doer.tries`), `BlanksSentence` blanks typed in the words (`DocView`'s `blank` slot), `ExerciseEditor` + `QuestionForm` (a blanks question's blanks `QuestionBlanks`, a robot challenge's `QuestionRobot`) + `QuestionValues` + `PartialMarksForm` (`lib/partialMarks.ts`), `ExerciseFormulaBox` a question's formulas (its answer, a true or false, Only when) in the shared formula box, worked out on one draw by `Http/Controllers/Exercise/ExerciseFormulaCheckController` → `Support/Exercise/Values::tried`, its names and slips `lib/formulaBox.ts`, and `QuestionWordsHelp` over its words (value chips putting in `{{a}}`, `{{= }}`, Make blank, a name inside `{{ }}` caught), `DrawnWords` + `lib/useDrawnWords.ts` what's typed drawn beneath it, each value by name and marked, `ExerciseResults` with `ExerciseRegrade` and `RegradeHistory`, `ExercisePrint`, `ExercisePickerDialog`; `lib/exercises.ts` the calls (and `when`, `textArea` the screens share); `pages/exercises/Shared.vue` its share link's page; `components/common/ShareLinkDialog.vue`, shared with notes)
    - a ```exercise block in a note (`features/notes/components/ExerciseBlock.vue`); words drawn by `features/chat/components/DocView.vue` (`full`: pictures and formulas)

### Maps, Trips (CMP-6, 7)

- **Backend:** `Http/Controllers/Map`, `Models/Map`, `Support/Maps`
- **Frontend:** `pages/maps`, `pages/trips`, `features/maps` (`composables/useTripPlan.ts` a trip as its page edits it, its days laid out in time by `lib/dayTimeline.ts`)

### Designs (CMP-49)

- **Backend:**
    - `Http/Controllers/Design` (designs and their folders; `source` for a note's block)
    - `Models/Design`
    - `Support/Design/DesignText` (reads and changes a design's text for MCP: same cases as the page, `tests/fixtures/designs.json`)
    - `Support/Design/Components` (the designs one uses whole, nested too, those the viewer may see: for the page, `source` and the renderer)
    - `Support/Design/DesignRender` + `DesignRenderController` (pictures from several sides for `get-design`, and list pictures for `designs:pictures`, drawn by the `chrome` service from the signed page `pages/designs/Render`)
    - `Support/Design/OpenScad` + `OpenScad/` (OpenSCAD read into a design's text -- the file cut into words `ReadsWords`, `Parser`, statements run `RunsStatements`, shapes `MakesShapes`, values `ReadsValues` over `Value`/`Formula`, written out `WritesDesign`: `OpenScadController` for the page, `create-design`'s `openscad`, the Create a design step's _Written in_; cases in `tests/fixtures/openscad.json`, built by `engine/openscad.test.ts`)
    - `Mcp/Tools/Designs`
- **Frontend:**
    - `pages/designs`
    - `features/designs`: `lang/` (parse, evaluate, edit -- the text)
    - `engine/` (Manifold build -- components built once per revision and kept for the page, ghosts left out of the solid -- text outlines, STL/3MF; `sweep.ts` lays a `tube` or `coil` along its curve: a cylinder warped onto it, smooth through the points or a helix)
    - `system/` (the system's own designs, each a record in `resources/parts/<name>` -- model.design plus part.json with what it is for and rated for -- an AA cell, battery holders, the Uno, the motor, offered to every build as `component system:<name>`; the admins' parts store `pages/admin/Models` + `Admin/ModelStoreController` shows them and the circuit parts made of them; any of them changed by an admin (#107, `Support/Design/SystemParts`): a design opened in the builder as a Design with `system_name` in the "Parts store" project, a breadboard part's drawing as `Models/Design/PartArt`; served at `/system-parts`, followed by `system/edited.ts` from the shared `systemParts` version and merged in `systemDesigns()`)
    - `components/` (DesignPreview on `components/model/useModelStage`, HandTools + `composables/useHandles` for moving by hand, the builder: PartsList, PartPanel, SizesPanel, FormulaField (a stepper, sizes picked as chips, quick maths, a number made a size, names suggested and slips caught) -- every change through `lang/edit.ts`, the text behind Code (`users.design_code`), Preview with DesignViews -- sides from `components/model/views.ts`, pictured by `useModelStage.views`; the list picture by `useModelStage.framed` -- EnclosureDialog, OpenScadDialog)
    - `lib/` (shapes for the palette, enclosure maker, KiCad reader)
    - **Mechanical parts and the Parts library (#150, #155):** 44 records in `resources/parts/` with `"kind": "mechanical"` (and 7 boards and sensors in the Electronics group), a `group`, `sizes` (picks for `with`) and, for a part that moves, a `kit` (its moving piece and joint) or `"piece": true`; `system/library.ts` (`LIBRARY` by `GROUPS`, `findParts`, `placePart`: a line at a size, or a kit's body, piece and joint), `components/PartsLibraryDialog.vue` from the palette's Parts button. A component sized where it is used: `with d = 4, length = 20` (`withSizes` in `lang/parse.ts` and `DesignText::withSizes`; built once per size in `engine/build.ts`, tested by `engine/sized.test.ts`). Browser suite `tests/e2e/parts-library.mjs`.
    - **Mounting points (#152):** a record's `mounts` (`name`, `at`, `facing` out of its face, `d`, `kind`: hole, thread, stud, seat, head, shaft, bore, spline, slot, pins, pulley; a sized part's numbers may be formulas of its lets); `system/mounts.ts` (`mountsOf` works them out at the size used, `placedMounts` where the build puts them -- turned x, y, z as Manifold does, repeated, mirrored -- `snapTo`, `fastenAt`: standoffs under, screws in, screw and nut through, `metricFor`), `components/MountPanel.vue` (Fasten and Snap to, in PartPanel). Tests `system/mounts.test.ts`.
    - **Bill of materials (#151):** `system/bill.ts` (`billOf`: bought by size through repeats, mirrors and designs used whole; made with size and volume), `components/DesignBill.vue` (the builder's fold, "To a table"), `Http/Controllers/Design/DesignBillController` + `Support/Design/BillTable` (the table "<title>: bill of materials", prices kept), `Support/Design/DesignBill` (get-design's `bill`). Tests `system/bill.test.ts`, `tests/Feature/DesignBillTest.php`, browser `tests/e2e/design-bill.mjs`.
    - `assembly/` (#156/#157): Export → **Build guide** (`BuildGuide.vue` + `GuidePanel.vue` on `components/model/useModelStage`; `guide.ts` builds each part alone with its later holes and splits its copies (`copies.ts`); `steps.ts` orders and titles the steps -- made, frames, motors and what they turn, boards, fasteners beside what they hold; `explode.ts` the apart offsets; `play.ts` tracks on `animation/timeline.ts`; `film.ts` records WebM to the Drive). Export → **Parts to make** (`PartsToMake.vue`; `make.ts`: made parts with their holes, overlapping same-colour lines joined, copies counted, laid flat by `flat.ts`, plates found by a Manifold slice; `laser.ts` lays plates on a sheet for `cad.store`, which takes `items`). STL/3MF writers `engine/export.ts` (`partsTo3mf`, `partsZip`). Browser suite `tests/e2e/design-guide.mjs`.

### Music (#132)

- **Backend:**
    - `Http/Controllers/Music` (songs and their folders)
    - `Models/Music`
    - `Support/Music/SongContent` (what a song holds, cleaned and capped before it is saved; its instrument names are the ones `engine/instruments.ts` builds; its parts in `Music/Song/`: `CleansMix` (mix, sound, tuning, buses, mastering), `CleansNotes` (notes, takes, lyrics, `pitch`, `nameOf`, `humanize`), `KeepsTime` (tempos, `seconds`, sections, `copy`))
    - `Mcp/Tools/Songs` + `Mcp/Tools/SongTool` (list, get a track's notes, create, update a track at a time; notes by name or drum, by beat or bar and beat; `SongContent::pitch`)
    - how notes are played (groove, chance, articulation, pedal, tuning): `lib/perform.ts`, once per render and per track live, so live and export agree; what a tap changes: `lib/tap.ts`; buses and sends: `Studio.shapeBuses`, `routedMix`; a track's expert controls: `components/studio/TrackExpert.vue`, `BusInspector.vue`
    - master chain and loudness: `lib/masterChain.ts`, `lib/loudness.ts` (self-contained, given whole to the audio thread by `engine/masterNode.ts`, so live play and an export run one code), `components/studio/{MasterChainControls,LoudnessReadout}.vue`
    - `songs.content` for a note's ```song block (`features/notes/components/SongBlock.vue`, played by `engine/blockPlayer.ts`, one at a time)
- **Frontend:**
    - `pages/songs`
    - `features/music`: `lib/song.ts` (the song's shape, drums by General MIDI pitch)
    - `engine/` (Tone.js: `studio.ts` the player -- channels with reverb/echo sends, Parts, takes as Transport-synced players, metronome, live notes at once, `heardBeat()` placing a recorded note where it was heard; `audioContext.ts` the page's short-buffer context made as the sound mode says, `follow()`; `channels.ts` what a track goes through, live and rendered alike (the shared reverb and delay, its channel and inserts, levels drawn, ducking); `parts.ts` a track's notes as a Part and its takes as players on a Transport; `render.ts` `renderSong` offline with the takes; `instruments.ts` the voice a track asks for (`voiceOf`, `makeVoice`), the synth, the sampler and the metronome, each kind in its own file -- `voice.ts` what a Voice is, `tunedVoices.ts`, `drumKits.ts`, `sampledVoices.ts`, `noiseVoices.ts`; `recorder.ts` the input on an AudioWorklet, its processing off, the first sample's frame kept; `calibrate.ts` the round trip by loopback or tapping, kept per device; `wav.ts`)
    - `composables/` (`useSong` saving with `useRevisionedSave` and undo; `useStudio` playing, recording, the computer's keys, Web MIDI; `useTakes` a take placed by the round trip, saved to the Drive)
    - `components/` (TransportBar, TrackList, StepGrid with its patterns, PianoRoll, TakeLane with Turn into notes, CalibrateDialog, PlayKeys, ChordStrip, LatencyInfo)
    - `lib/theory.ts` (a key's chords, progressions, a bass under them), `lib/patterns.ts` (drum patterns and a fill), `engine/pitch.ts` (a sung tune as notes, by YIN)
    - `lib/midi.ts` (Standard MIDI Files out and in), `lib/edits.ts` (sections, copying bars, humanize), `lib/tempo.ts` (tempo changes stepped a beat at a time), `lib/chords.ts`; `composables/useLevel` (Simple, Full or Studio, per device) with `LearnGuide.vue`; `SongParts.vue` (sections, copy bars)
    - Studio, the third level (#134): `components/studio` (`StudioView` lays out Arrange, Mixer and Sound check for each screen size: a side panel on a computer, a sheet on a tablet or phone; `MixerView` a console or cards (a channel's M and S `ChannelMuteSolo`), `TrackInspector`, `MasterPanel`, `LevelLane`, `SoundCheckPanel`), `SongEditor.vue` (the tracks and editors every level shares), `lib/mix.ts` (EQ, compressor, ducking, levels drawn, the room and echo, the same for live and export), `lib/soundcheck.ts` + `engine/soundCheck.ts` (renders and judges; the result is `content.check`, which `get-song` reads). In `renderSong`, a track compressed, ducked or drawn on is gathered whole and then put through them, since a compressor can't be worked in pieces
    - A sound file on a layer: `SoundSource.vue` (device or Drive) and `useTakes.addSound` (a take like one recorded; the song grows to hold it)
    - Sampled instruments in `engine/sampledVoices.ts` (`SAMPLED`; each note a buffer source through a low-pass as dark as `lib/touch.ts` says, only the recordings a song needs fetched, each decoded once for the page; a synth stand-in, and a warning, when missing; background rain and noise from `lib/noise.ts`, made in `engine/noise.worker.ts`) from `public/music-samples`, fetched by `bin/music-samples` (kept out of git; CC BY 3.0, credited in the track settings); `Playhead.vue` moves itself, `BarRuler.vue` sets the start or a loop, `LyricsView`/`LyricsDialog` the words to sing (`content.lyrics`; fitted to the song's sections by `composables/useLyricsFit.ts`)

### Laser CAD (CMP-50)

- **Backend:** A board of kind `cad` (`boards.cad`: sheet, kerf): `Board/CadController` (list, new, sheet), `BoardController` sends it on; `routes/features/cad.php`
- **Frontend:**
    - `pages/cad`
    - `features/cad`: `context.ts` (10 units a mm, cut/score/engrave, `useCad` for the board's own parts)
    - `outline.ts`
    - `combine.ts` (join/cut/overlap, kerf)
    - `export.ts` (SVG/DXF)
    - `dxfIn.ts` (a DXF read in as outlines, on `lib/dxfRead.ts`)
    - `box.ts` (finger joints, round a board, built in 3D)
    - `stitch.ts`
    - `materials.ts`
    - on the board: `CadBar`
    - `CadInspector` (the inspector's `top` slot)

### Floor plans and houses (#140)

A board of kind `floor_plan` (`boards.plan`: storeys, wall thickness, roof, north, site), at /floor-plans/{ref}; the same board in 3D at /houses/{ref}. Listed under Boards › Floor plans and 3D › Houses (`lib/appFamilies.ts`, both "alongside" boards and designs). Pieces follow IFC's model: centre-line walls with a thickness, doors and windows in a wall's opening, rooms as the spaces walls close off (named by a room item inside), storeys, stairs, furniture.

- **Backend:**
    - `Board/FloorPlanController` (list as plans or houses, new -- empty, a sample or a file read on the page -- the plan page, the house page, settings), `routes/features/floorplans.php`; `BoardController` sends `plan` to the page and `content`
    - `Support/FloorPlan/PlanSettings` (settings cleaned and merged), `PlanItems` (pieces sent cleaned: kinds, ranges, a door on a wall that is there, boxes), `FromRooms` (a house described by its rooms in metres made into walls, doors, windows, stairs, furniture -- as `samplePieces.ts` does; shared cases `tests/fixtures/floorplan-descriptions.json`) with its parts: `Metres` (a description's points and boxes made board points, a point measured along a wall, what is wrong said back), `Runs` (fences leg by leg, gates in the fence nearest, furniture runs along a path), `FurnitureLaying` (pieces by their middle, against a wall clear of its doorways, beside or in front of another, chains, areas), `PlanMistakes` (what is drawn wrong, said to an agent: furniture on furniture or in a doorway, stairs into walls); `Furniture` (the catalogue's sizes from `features/floorplans/pieces.json`, how a piece is laid, `turnFacing`); `RoomTypes` (#187, beside `RoomTypeController`)
    - MCP `Mcp/Tools/Boards/{CreateFloorPlan,GetFloorPlan,UpdateFloorPlan}` on `FloorPlanTool` (metres, x east, y north; read as column/row tables, a summary first, a storey or part at a time; an update answers with only what it touched; a run of fence by `path`, an area by `rect`)
- **Frontend:**
    - `features/floorplans`: `model.ts` (the pieces, `PlanSettings`, board units are cm), `geometry.ts` (walls mitred at corners, carried into a T, joined by Manifold's CrossSection into one outline whose holes are the rooms; a block standing free in a room is its island, not its floor), `context.ts` (`providePlan`/`usePlan`: one storey's shapes for the whole board; `planOrder`), `drawing.ts` + `PlanShape.vue` (each piece drawn in `BoardItem`), `PlanUnder.vue` (floors, unnamed rooms' areas, the storey below), `edits.ts` (snapping, typed lengths, walls dragged with their joins, a room's walls sharing those there, a door put on a wall), `usePlanEditing.ts` (the plan's tools on the canvas, like the pen: wall, room, door, window, furniture, stair), `PlanOverlay.vue` (handles, lengths, ghosts, overall sizes, the walker), `checks.ts` (rules of thumb from Thailand's building rules), `mistakes.ts` (what is drawn wrong: walls on each other, a wall in a doorway, doors overlapping or past their wall's end or taller than it, a stair into a wall or furniture, a name in another room's space; ringed by `PlanOverlay`, listed in `PlanSettingsPanel`), `furniture.ts` + `pieces.json` (groups; `draw`: "area" dragged to size, "run" drawn corner to corner; a "zone" names an area and is never built), `layers.ts` (layers by zone, room, outside, walls); fences (kind `fence`, a wall's part: joined and dragged as walls are, closes no room) and gates (kind `gate`, a door's part on a fence), built and sent out as furniture runs by `model.ts` `fenceRuns`; phases (`plan.phase`, `builtBy`: the plan and 3D as built by one, the bar's Phase); doors `dayOpen` (open 8–18 in the 3D), `samples.ts` (sample houses) on `samplePieces.ts` (`sampleItems`, `fromDescription`: rooms in metres made into pieces, as FromRooms does), `roomTypes.ts` (room types, #187; its parts `roomTypeModel` (a type and its tag), `roomTypeMake` (a room made a type), `roomTypeTurn` (flipped, turned, laid out), `roomTypePlace` (put down and put down again, walls shared by `merge.ts`), `roomTypeChanges` (changed by hand since)), `files.ts` (a file read into a plan), `listed.ts` + `components/PlanCard.vue` (the Floor plans and Houses list pages' plans and cards); `components/` `PlanTools`, `PlanSide` (Things catalogue with 3D pictures from `houses/pieceThumbs.ts`, loaded when first drawn, the pictures drawn so far in `houses/thumbsKept.ts`; and the layers), `PlanInspector` (a room's height takes its inside walls), `PlanSettingsPanel`, `PlanBar` (out and in), `NewHouseDialog`
    - Looking at it from afar: `houses/views.ts` (a room's corners, its ceiling, above, outside, points) shot on `pages/houses/Views` by the `chrome` service's /run, `Support/FloorPlan/HouseViews`, MCP `look-at-house`; the plan's printed sheet as a picture there too (MCP `get-floor-plan` "image"). Facing: `furniture.ts` `turnFacing`/`WALL_HUNG`/`SEATED_AT`, checked by `mistakes.ts` `facingWrong`; the walker (`PLAN_WALKER`) dropped on a plan opens the 3D walking there
    - `features/floorplans/exchange`: IFC4 out -- `ifc.ts` (the export) on `ifcKit.ts` (owner, units, geometry and property makers), `ifcPieces.ts` (doors, windows, rooms, stairs, furniture), `stepWrite.ts` (STEP values and lines), `ifcIds.ts` (GlobalIds); IFC in (IFC4 and 2x3) -- `ifcRead.ts` on `ifcModel.ts` (the entities as a model: relationships, placements, units, shapes) and `stepRead.ts` (the STEP parser); DXF out on AIA/NCS layers (`dxf.ts`) and in as an underlay to trace (`dxfUnderlay.ts` on `lib/dxfRead.ts`, walls from line pairs in `dxfWalls.ts`); Sweet Home 3D out and in (`sh3d.ts`, `unzip.ts`, `xml.ts`); a sheet to print at scale (`svg.ts`); `plan2d.ts` the storey drawn once for DXF and SVG
    - `features/houses`: `build.ts` (`buildHouse`: each storey in turn, then the roofs and the lawn; its parts in `build/`: `solids.ts` (Manifold solids made into meshes in metres, the sizes, the build's `Kit`), `walls.ts` (walls raised with their openings cut, faces finished by the room in front; the walker's edges), `rooms.ts` + `lights.ts` (slab, floors, ceilings; an office's suspended ceiling with LED panels, downlights, battens), `fittings.ts` (doors and windows in their openings), `stairs.ts`, `furnish.ts`, `roof.ts` + `roofShape.ts` (roofs over rectangles covering the footprint; curved roofs' arches and lamps), `types.ts`; a lift's shaft through the floors above), furniture by `furniture3d.ts` (`furnitureModel`, each piece drawn into `parts.ts` `Parts` by `home3d.ts`, `bathroom3d.ts`, `office3d.ts`, `storage3d.ts` (a storage business's shop shelf, stock racking, speed gates, kiosk), `warehouse3d.ts` (forklift, goods lift, floor zones, lockers, server rack), `grounds3d.ts` (car, bollards, parking, pylon sign, hedge, solar panels, pool), `outdoor3d.ts` (signs, fence, gate, cameras, steps, ramps)), `materials.ts` (`HouseMaterials`: finishes as small made textures from `patterns.ts`, pictures with words from `signs.ts`; UVs in metres by `metreUv.ts`; carpet tiles, the ceiling grid), `sun.ts`, `walk.ts` (collision against the storey's walls, stairs), `useHouseStage.ts` + `HouseView.vue` (orbit or walk, quality tiers measured; its parts in `stage/`: `types.ts`, `sky.ts`, `roomLights.ts`, `walker.ts`, `view.ts` (framed, or kept on the device), `quality.ts`, `files.ts` (picture, glTF)), `HousePane.vue` (its bar; `HouseView`, and three.js with it, loaded when the pane first shows)
    - On the board: `kinds.ts` (`floor_plan`), `BoardCanvas` with `canvas/useFloorPlan.ts` (the plan's context, storey and phase, tools, room types, a click on a floor, the walker and the 3D beside) and the plan's overlay; its panels are fetched with a floor plan only (`canvas/kindParts.ts`), `BoardView` (a plan read-only, a storey at a time), `BoardItem` (`PlanShape`); in a note the ```board block shows a plan's storeys or its house in 3D (`frame: storey:<id>` / `frame: 3d`)

### Circuits

A board of kind `circuit`, at /circuits/{ref}.

- **Backend:**
    - `Board/CircuitController` (list; new ones empty -- a breadboard and an Uno only when asked; `store` takes the `items` of one built from a diagram), `BoardController` sends it on; `routes/features/circuits.php`
    - Parts are symbols, each one record in `resources/parts/<id>` (part.json: pins, values, ratings, limits, family; art.svg; model.design), read by `Support/Board/Parts.php` (and Symbols)
    - MCP: `Mcp/Tools/Boards/GetPart` (get-part), `{CreateCircuit,GetCircuitBench,CircuitAsDiagram}` via `Support/Board/Breadboard.php` and `collab/breadboard.mjs`
    - The Parts page (`/parts/{name}`, sidebar app `parts`): `Parts/PartController`, `pages/parts/Index.vue`, `features/parts/`. A part whose 3D is wholly another record's (the DC motor's 130 motor, the Uno's board) is listed once, as it is wired; a family's kinds as tabs. Admins change data (`PartData`, served by `SystemParts`), drawing (`ArtEditor`) and 3D design (`PartModelEditor`) in place.
- **Frontend:** `pages/circuits`, `features/circuits`:
    - **Parts:** `catalogue.ts` (each part's record: BREADBOARD_PARTS drawn from art.svg, partModel from model.design, ratings, limits, families, variants; `PartRatings.vue` shows them), `parts.ts` (the pitch, LED colours), `artImages.ts` + `bands.ts` (their pictures), `boards.ts` (an Uno at 5 V, an ESP32 at 3.3 V: pins, limits, thresholds, strapping pins), `bulbs.ts` (a filament's rating, heat, light and life), `edits.ts` (a part's model or drawing as an admin changed it)
    - **The bench**, worked out: `simulate.ts` is the entry (`runBench`, `benchAfter` for MCP's `after`, `hasBench`, `withTolerance`, `acOf`); how it is worked out is in `bench/`:
        - `types.ts`, `common.ts` (limits, `troubled`, `distinctBreaks`/`distinctFixes`)
        - wiring and solving: `wiring.ts` (nets, `netOf`), `pieces.ts` (each part as solver pieces), `arduino.ts` (a board's supplies, driven pins and the checks on them), `settle.ts` (transistors, drivers, bulb filaments, round by round)
        - one run, read and said: `once.ts` (`benchOnce` and the `Run` its stages share), `readings.ts`, `advice.ts` (fixes), `ratings.ts` (ratings, peaks, start surges), `miswired.ts` (legs joined to nothing, what can't work as wired, open battery loops)
        - around a run: `broken.ts` (`withBroken`), `steady.ts` (`steadyBench`, `runningBench`, `withStarts`), `pwm.ts`, `ac.ts` (`cycleBench`: 40 steps a cycle), `run.ts`, `tolerance.ts` (each resistor nudged within its ±%)
        - `useBoardCircuit` (in `boards/circuit`) ticks it a frame at a time while `settling`; `breaking.ts` keeps what broke on the item while its switch is on; `ScopeView.vue` draws a part's volts through two cycles
        - tests share their setup from `testBench.ts`
    - **Fixes:** `fixes.ts` (a fix as item edits: "Fix it" in `BreadboardPanel` through the canvas's `fixIt`; get-circuit-bench hands them on as update_items)
    - **Diagrams:** `fromDiagram.ts` (a schematic -- drawn or written as text -- built on a breadboard) and `buildCircuit.ts` (from a board's Circuit dialog, a note's circuit block or "From a diagram"), `toDiagram.ts` (back to a schematic), `layOutAgain.ts` (built again from its kept diagram)
    - **On the bench:** `BreadboardPanel.vue` (pins by hand, the sketch, serial; Build: `WiringGuide.vue` + `guide.ts`, lit by `GuideMarks.vue`), `PartReadingTip.vue` + `TroubleMarks.vue` (readings, what is wrong), `netHover.ts` + `NetMarks.vue` (the net under the pointer)
    - **In 3D:** `models.ts` (each part's model.design, shown by `PartInspector.vue`/`PartModel.vue`, and `PartModelDialog.vue`), `motion.ts` + `designs/components/moving.ts` (what moves: `SeeItWork.vue`, or as the bench has it), `RoomLights.vue` (lights out: the stage's `lit` in `components/model/useModelStage.ts`), `LightTint.vue`
    - `arduino/` (sketches run in the browser; see "Adding something")
    - **Sensors fed from outside, and the twin:** `world.ts` (`setWorld`/`clearWorld`, `BenchState.world`; the LDR curve and `lightOfLux`, `irLine`, `rangersOn`/`useRangers` for the chip's HC-SR04s), `twin.ts` (`useCircuitTwin`, `actuatorsOf`; `useBoardCircuit` calls `showBench`, `BreadboardPanel` calls `sketchRunning`), `arduino/ranger.ts` (HC-SR04 echo in chip cycles)
    - **A real Uno on USB:** `arduino/flash.ts` (STK500v1/Optiboot over a `FlashPort`; `flashOverUsb`), `UploadToUno.vue`; `lib/webSerial.ts`
    - **On the board engine:** legs join the hole they sit on (`boards/circuit/netlist.ts`), jumpers routed round used holes (`model/routing/`, `model/connectors/`), readings drawn by `drawing/kinds/SymbolShape.vue`; the canvas's `circuit` prop puts the parts first and the bench on; `boardTools.ts` (`circuitTool`) is all a circuit offers: the board's other tools never show on one

### Robots (#144–#146, CMP-49 CAP-347/348, CMP-51 CAP-349)

A design that moves: joints, sensors and moves are lines of its text, tried on the design page's Robot view, posed or in physics.

- **Text:** `features/designs/lang/robot.ts` (joint, sensor, move lines and `base: fixed|free`, read inside `parseDesign`; `robotProblems` for what only the whole text can say), `lang/robotEdit.ts` (lines written back: `writeJoint`, `writeSensor`, `writeMove`, `setRobotLine`, `setBase`, `renameInJoints`). PHP mirror `Support/Design/RobotText.php`, called from `DesignText::read` (`robot` in what it reads); shared cases in `tests/fixtures/designs.json`. MCP `get-design` shows `robot` (`DesignTool::robot`); `create-design`'s description says how to write them.
- **Worked out:** `features/robots/rig.ts` (`rigOf`: bodies -- the base and each joint's parts -- joints parents first, defaults for a servo, a TT motor and a slide; `driveOf` for a car's keys), `kinematics.ts` (`poseBodies`: posed by joints alone), `bodies.ts` (each body built on its own by `buildDesign`).
- **Physics:** `features/robots/physics.ts` (`RobotWorld` on Rapier, `@dimforge/rapier3d-compat`: convex hulls per piece, revolute/prismatic impulse joints with force-based motors capped at the joint's torque -- a servo saturating a few degrees off, a DC motor's torque falling to none at top speed; sensors by ray, floor line, contact, lamp), `worlds.ts` (floor, walled box, line track, obstacles, in metres). Tests in `physics.test.ts` on the samples in `samples.ts`.
- **Loaded when used:** `clock.ts` (the physics's step and most frame, for a page to keep time without the engine); `physics.ts` (Rapier) comes by `import()` when a robot is first run (`useRobot.ts`, `challenge.ts`'s `Trial.make`). `challenges.ts` says what each challenge is (light: a note's block lists them); `answers.ts` a program that does each, for `/demo/robots`.
- **On the page:** `useRobot.ts` (the loop: pose or physics, moves played on `features/animation/timeline.ts`, keys driving, the twin as a `Link`), `RobotView.vue` (the world and bodies on `components/model/useModelStage`, drawn by `features/designs/engine/meshes.ts`, shared with DesignPreview), `components/RobotPanel.vue` with `RobotJoints`, `RobotDrive`, `RobotMoves` (keyed on the Lab's `LabTimeline`), `RobotSensors`, `RobotAdd`. `pages/designs/Show.vue`'s Robot button.
- **Talking to a robot:** `features/things/link.ts` -- one `Link` for the twin, a thing over MQTT and a board on USB; messages `{set: {joint: value}}` in, `{joints, sensors}` out.
- **Examples:** `pages/demo/Robots.vue` at `/demo/robots` (`routes/demo/web.php`), each example a `components/RobotExample.vue`; `autopilots.ts` (a line follower and an obstacle avoider driving the sample car from its sensors, each beside its Arduino code; tested in physics by `autopilots.test.ts`).
- **The twin, from a circuit (#146):** `features/robots/twin.ts` (the sketch's `// robot: <ref>` line, `pairsOf`: as said, by name, then in order; `jointsFromCircuit`), `components/CircuitRobot.vue` (in `BreadboardPanel`: Drive a robot, Show the robot; the robot run, `CircuitRobotPanel.vue` with the physics, is fetched the first time it is shown), `components/RobotTarget.vue` (Drive the real one: a thing or a USB board, Follow it).
- **Program as blocks (#153):** `features/robots/program/`: `compile.ts` (Blockly's saved JSON read into statements, no Blockly), `run.ts` (`Runner`: steps with jumps, a step budget each frame, waits by the robot's time), `arduino.ts` (`sketchOf`; `defaultPins`/`pinsOf`/`pinProblems` for an Uno), `examples.ts` (programs to start from, made from the rig), `blocks.ts` (the robot's Blockly blocks, toolbox, themes), `useProgram.ts` (kept, run on the robot), `components/RobotProgram.vue` (the Program fold in RobotPanel) with `ProgramBlocks.vue` (Blockly, lazy) and `ProgramArduino.vue` (pins, sketch, compile check). Kept in `designs.program` (jsonb) by `Http/Controllers/Design/DesignProgramController` (`GET|PATCH designs/{design}/program`); `Design::blockCount` for get-design's `program`. Blockly's media in `public/blockly/`. Tests `program.test.ts`, `arduino.test.ts`, `tests/Feature/DesignProgramTest.php`.
- **Robots that do a job (#154):** `physics.ts` adds moving blocks (`world.things`, `RobotWorld.things()`), `push()`, and the tilt/heading/angle sensors (`leanOf` and `poseSensors` in `kinematics.ts`); worlds "Table with blocks" and "Sorting" in `worlds.ts`; `autopilots.ts` programs each with `start()`, a stateful `(readings, dt)` step: line, avoid, balance (PID), sort; samples `gripper`, `walker`, `balancer`, `conveyor`, proved in `jobs.test.ts`. Physics settings that hold a grip: `lengthUnit` 0.01, 24 solver rounds, servo set-points spread over a frame's steps.
- Browser suites: `tests/e2e/robots.mjs`, `robot-twin.mjs`, `robots-examples.mjs`, `robots-jobs.mjs`, `robot-program.mjs`.
- Guide: `resources/guide/14-designs/03-robots.md`, `04-real-hardware.md` (the check on real boards, #158).

### Things (#147, CMP-55)

Real boards on the app's own MQTT broker.

- **Backend:** `Http/Controllers/Thing` (ThingController -- the list, also as JSON for a robot's panel; ThingBrokerController for the broker's `/internal/things/{auth,heard,seen}`), `Models/Thing`, `Support/Things` (Broker: publish, tokens, logins), `routes/features/things.php`, MCP `Mcp/Tools/Things` (list-things, tell-thing); workflows `Kinds/Things` (trigger.thing, thing.tell), `Steps/ThingTell`, `Inbound/ThingHeard`
- **Frontend:** `pages/things` (`Index` the list, `Show` one thing's own page, #178: header, tabs Live / Wired to it / Program kept in `?tab=`), `features/things` (`link.ts` the contract every robot link keeps, `mqttLink.ts`, `serialLink.ts` for USB, `ThingLive.vue` its link, graphs and Tell it, `ThingProgram.vue` its login and program, `things.ts`)
- **What is wired to it (#168):** `Support/Things/ThingParts` (each kind: pins, every setting with defaults and limits, a board's pins, the checks said beside a part, calibration), `ThingSetup` (kept; read off a Circuits drawing through the Node bench's `thingParts` op, `features/things/fromCircuit.ts`), `ThingController::parts`/`fromCircuit`, `features/things/ThingParts.vue` on its page; MCP `get-thing`, `update-thing`; suite `tests/e2e/thing-parts.mjs`
- **Its program (#169):** `Support/Things/ThingSketch` (the Arduino sketch made from its parts for an ESP32 or an Uno -- each part's code in `Things/Sketch/WritesParts`, Wi-Fi, serial commands, setup() and loop() in `Sketch/WritesFrame`: each part read, each output moved for its time then rested, stop/test, the serial commands, the MQTT link; an expert's own code between `// ---- your own: <place> ----` marks, or a whole sketch, in `settings.sketch`), `Network` (the broker found by mDNS name `things.mqtt_name`, else `things.mqtt_host`), `ThingProgram` (shown without its secret, kept as edited, compiled), `ThingSketchController` (`things.sketch`, `things.sketch.update`, `things.compile`), `Support/Arduino/Arduino::compile($sketch, $board, files, warnings, libraries)` and `::libraries($words)` (`arduino.libraries`); the compile service `docker/arduino` has the ESP32 core, keeps an ESP32's sketch and build folders between compiles, says the sketch's own warnings, and installs libraries from the Arduino library list on demand into `/tmp/libs` (its own arduino-cli data/user folders, the cores linked); `ThingProgram.vue` (CodeEditor, Keep, Compile, problems by line); MCP `get-thing-sketch`, `update-thing-sketch`, `compile-thing`; suite `tests/e2e/thing-sketch.mjs`
- **Its board on USB (#170):** `features/things/usb/` -- `ThingUsb.vue` (On USB on the Program tab: Set up, Its Wi-Fi, the serial monitor), `flashEsp32.ts` (esptool-js 0.7.0, our own reset after), `boardSerial.ts` (the port as lines; `joinLine`, `shownSent` hides a password), the Uno through `circuits/arduino/flash.ts`; `ThingProgram::firmware` / `things.firmware` (compiled with its secret, files at offsets or HEX); `lib/webSerial.ts` `openProblem` (the Linux dialout hint); `tests/e2e/fake-esp32.js` a pretend ESP32 (esptool's SLIP protocol, then the made sketch's commands) for vitest and browser suites; suite `tests/e2e/thing-usb.mjs`. This machine's own USB, for MCP (admins): `Support/Things/ServerUsb` -> compile service `/usb`, `/usb/flash` (esptool / avrdude), `/usb/serial` (termios, 10 s at most; ports by the machine's names, seen under `ARDUINO_USB_DEV`), tools `list-usb-boards`, `flash-thing`, `thing-serial` (a Wi-Fi password never in answers)
- **Guided part tests (#171):** `Support/Things/ThingTests` (each kind's steps, what is heard while one runs -- hooked into `ThingBrokerController::heard` -- each step ended by what it needs or by `Jobs/EndThingTestStep` at its time; the bench's likely causes; a soil sensor's dry/wet kept as its calibration; the record in `settings.tests`, carried through `ThingSetup::save`), `ThingTestController` (`things.tests`, `.store`, `.stop`), `features/things/ThingTests.vue` on Wired to it; the sketch's own test moves are 3 s/2 s; MCP `run-thing-test`, `get-thing-tests`; suite `tests/e2e/thing-tests.mjs`
- **Controls and named readings (#172):** `Support/Things/ThingMoves` (each output's range, 1/3/5/10 s capped by its part's most_on and the thing's cap; Stop all), `ThingMoveController` (`things.move`, `things.stop`, `things.latest`), `ThingParts::readingsOf` and `::calibrated` (named, in units, two-point line clamped) as `features/things/calibrate.ts` on the page; `ThingControls.vue` (Move it + Stop all) and Tell it folded in `ThingLive.vue`, filled in as rows (`JsonField` with `inner`: its driven parts offered under "set", suite `tests/e2e/thing-tell.mjs`); `Readings.real` makes graph values real, the raw kept; Set from now in `ThingParts.vue`; MCP `move-thing`, `stop-thing`, `readings` in get-thing; suite `tests/e2e/thing-controls.mjs`
- **History and alerts (#173):** table `thing_readings` (a point a minute per reading path: avg/low/high/count, as calibrated), `Support/Things/ThingHistory` (kept on each heard, series in clock-aligned steps, CSV, `things:prune-history` daily after `settings.history_days`, 30), `ThingAlerts` (rules in `settings.alerts`, state in `settings.alert_state`; checked on heard/seen and by `things:alerts` each minute; told once then quiet, back to normal; a "Thing alerts" chat room or a Telegram/LINE connection), `ThingAlertWorkflow` (Make a workflow from this), `ThingHistoryController`, `ThingAlertController`; `features/things/ThingHistory.vue` on Live, `ThingAlerts.vue` its own tab; MCP `get-thing-history`, `list-thing-alerts`, `save-thing-alert`; suite `tests/e2e/thing-history.mjs`
- **Things are a live list:** `Thing` uses `TellsLists` (`LISTED_BY` name, online, settings, parts -- not each message), kind `things`; `pages/things/Index` and `Show` both kept fresh by `features/things/useThingsFresh.ts` (on `useSpaceChanges`), said as `seenLabel` (`things.ts`)
- **Readings as live graphs (#167):** `features/things/readings.ts` (every number in a message by its JSON path, the last 2 minutes of each, on/off once both 0 and 1 are seen, stale after three usual gaps; hidden and pinned choices per thing in localStorage) and `ThingGraphs.vue` in `ThingLive.vue`, the raw messages folded under it; the broker passes readings on (`docker/mqtt/access.mjs` `relay`) at most once a second per thing, one call in flight; browser suite `tests/e2e/things-graphs.mjs`
- **Broker:** `docker/mqtt` (aedes; overlay `compose.yml`; `access.mjs` decides, tested by `access.test.mjs`), reached at `/mqtt` through `docker/nginx/app.conf`

### Drive (CMP-8)

- **Backend:**
    - `Http/Controllers/Drive`, `Models/Drive` (`PictureVector` how a picture looks), `Support/Drive/PictureLooks` (Find similar, CAP-222: vectors made by `Jobs/MakePictureVector`, compared in PHP), `Support/Drive/Transcribing` (Transcribe, CAP-223: `Models/Drive/Transcript`, `Jobs/TranscribeDriveFile` on the checks queue, `TranscriptController`), `Support/Drive/PdfExtracting` (a digital PDF's own text, page by page, and the pictures it holds, #77: `Models/Drive/PdfExtract` (table `drive_pdf_extracts`, pictures on the local disk `drive-pdf/<file ref>/`), `Jobs/ExtractPdf` on the media queue, `PdfExtractController`, `features/drive/components/PdfDialog.vue` (its pages and pictures `PdfContent.vue`, shared with the Lab's PDF tab `features/lab/components/LabPdf.vue`, `LabController::pdf`/`pdfPicture`); read by `docker/ocr/server.py`'s `/extract` with PyMuPDF, no OCR; how it was chosen: the ZyrenN note "PDF extraction: what was measured", bench in `~/zyrenn-lab-work/pdf-extract`)
    - the media editor (#122): `Support/Drive/MediaEdit` (what an edit is), `MediaRenders` + `Jobs/RenderMedia` (made on the `media` queue, `media-worker`), `Support/Media/Media` (the only way to the `media` container, `docker/media`), `Drive/MediaEditController`
    - several chosen at once (#138): `Support/Drive/Selection` (move, trash, put back, delete for good, undo by a signed token, a zip's entries; each item checked on its own, what can't be done left out and said), `Drive/DriveSelectionController` (`drive.selection.*`), `DriveZipController` (`?pick=`: a chosen zip kept a few minutes in the cache)
    - spreadsheets, seen and edited (#189, CAP-468): `Support/Spreadsheet/Workbook` (one reader for every use: PhpSpreadsheet for xlsx/xlsm/xls/ods/csv/tsv/gnumeric -- each cell's shown text by its number format, `general()` for Excel's General, a formula's cached result, links, notes, looks, merges, sizes, frozen panes, pictures; `values()` for plain rows; big books cut by `ReadUpTo`), `Support/Spreadsheet/Office` (the `office` service, `docker/office`: LibreOffice makes Numbers/xlsb/StarOffice/Lotus into xlsx, and reads and writes ODS when it is there), `Support/Spreadsheet/DriveSheets` (a Drive file read once per version into the local disk `drive-sheet/<ref>/<version>/`: `book.json`, `sheet-<n>.json`, pictures; pages of rows), `Support/Spreadsheet/SheetEdits` (the edits -- set, clear, merge_cells, unmerge_cells, rows, columns, sheets, link, style with underline/strikethrough/size/borders/format/wrap -- applied in order under a per-file lock, saved in the file's own format or as an xlsx beside it, the first change keeping "(original)" by `DriveFile::keepOriginal`, shared with the photo editor; `blank()` a new one), `Drive/SheetController` (`drive.files.sheet.*`: a book, a sheet's rows, its pictures, edits), `Sheets/SpreadsheetController` (the Spreadsheets app: `sheets.index`, `sheets.show`, `sheets.store`; `routes/features/sheets.php`; `sheets` in `Support/Apps`, placed after Tables by migration 2026_11_21_120000), `Support/Spreadsheet/XlsxParts` + `Package` (what PhpSpreadsheet doesn't write, carried from the file as it was after each save: customXml, webextensions, shapes/text boxes/connectors into each sheet's drawing, unmoved pictures' exact EMU places; threaded comments' words as the cell's note), working on it together (#192): `Support/Spreadsheet/SheetLive` + `Events/SheetChanged` on the presence channel `sheets.{file}` (an edit's cells as they show now, `via` app or claude; `version` when other bytes come in, from `DriveFile`'s updated hook), `Table/TableSheetImportController` (a book's sheets for the Tables import), MCP `Drive/{GetFile (sheet, range, page), EditSpreadsheet, CreateSpreadsheet, ReadsSheets}`, the workflow step `drive.sheet` (`Workflow/Steps/DriveSheetRead`); ThaiPay's bank files (`ThaiPay/Sheet`) read through `Workbook` too. Tests `DriveSheetTest`, `McpSheetTest`, suite `tests/e2e/drive-sheet.mjs`; fixtures by `TestCase::workbook()` and `tests/fixtures/sheets` (written by LibreOffice)
    - videos some browsers can't show (#128): `Support/Drive/VideoCodec` (a video's codec from its MP4/MOV boxes), `Support/Drive/PlayableCopy` + `Jobs/MakePlayableCopy` (an H.264 copy beside the original, on the `media` queue; `DriveFileController` sends it to whoever watches; `drive:playable-copies` for older ones), `Drive/MediaController` (the Media editor app), `Mcp/Tools/Media`
- **Frontend:** the Spreadsheets app `pages/sheets/{Index,Show}.vue` on `features/sheets/` (`components/SheetEditor.vue` tools, the formula bar, tabs, `readonly` for a preview; `components/SheetGrid.vue` cells, choosing, typing, the clipboard, pictures; `components/SheetTabs.vue`; `lib/useSheet.ts` reading rows, sending edits one batch at a time, undo, working on it together over `composables/usePresence` (now with whispers: `cursor` where each person is, `typed` what they typed before their save; `SheetChanged` patched in, rows read again after); `lib/grid.ts` cell names, merges, links, TSV, tested; `lib/api.ts`, `lib/types.ts`); the Drive only previews one, `features/drive/components/SheetPreview.vue`; `features/tables/components/TableImportDialog.vue` (a book from the device or the Drive, its sheet chosen), `features/drive` (`composables/useDriveSelection.ts` the Drive's selection and its calls, used by `pages/drive/Index.vue` and `DriveTrash.vue`; `FileCard` as a card or a row), `components/media`, `components/photo`, `components/model` (3D viewer on Three.js, CAP-229; loaded only when a model is shown), `components/media-editor`, `lib/mediaEdit.ts`, `pages/media`

### Projects (CMP-9)

- **Backend:**
    - `ProjectController`
    - `ProjectMemberController`
    - `Models/Project`
    - `Models/Membership`
    - types and apps: `Models/Apps/ProjectType`
    - `ProjectTypeController` (admin)
    - `ProjectAppsController` (a project's and a person's apps)
    - `Support/Apps` (the app registry, what is on, the shared `sidebar` prop)
- **Frontend:**
    - `pages/projects`, `pages/admin/ProjectTypes.vue`, `pages/settings/Apps.vue`
    - `components/app/SidebarGroups.vue` (the sidebar and the admin preview), `NewProjectDialog.vue`, `AppsEditor.vue`, `features/apps/GroupsEditor.vue`
    - `lib/apps.ts` (the registry's page side)
    - contract `types/apps.ts`

### Chats, Inbox (CMP-10, 37)

- **Backend:** `Http/Controllers/Chat`, `Models/Chat`, `Support/Chat`
- **Frontend:** `pages/chats` (Index, Show, Groups, Inbox), `features/chat`

### Workflows (CMP-11)

- **Backend:**
    - `Http/Controllers/Workflow`
    - `Models/Workflow`
    - `Support/Workflow` (Engine -- a run's start and every status move; its parts in `Workflow/Running/`: `ClaimsSteps` (a step taken, within RunLimits), `FinishesSteps` (done, waiting, retried, error path), `Settles` (what runs next, steps at once, a run ended), `TakesTurns` (a chat's runs in order, a trigger's "at once", For each callers), `RunsAgain` (again, a step alone), `Recovers` (workflows:recover); `Inbound/Envelope` what came in, in one shape, each service's reading in `Inbound/Envelope/` (`ReadsTelegram`, `ReadsLine`, `ReadsMeta`, `ReadsGitHub`, `ReadsPayments`); NodeTypes + ServiceKinds over `Kinds/`, `Steps/`, `Inbound/`; steps laid out left to right by `Layout` -- Tidy up, MCP `arrange`; mail coming in: `Inbound/MailPoll` (each minute, `workflows:mail-poll`) + `Inbound/MailMessage`, over `Support/Outside/Imap` (ImapClient, ImapMailboxes bound for tests), steps `Steps/Mail*`)
- **Frontend:** `pages/workflows`, `features/workflow`
    - a formula, or a template's `{{ }}`, in the shared formula box: `components/editor/WorkflowFormulaBox.vue` (in `StepSettings`, `SettingText`, `NamedValues`), its names and slips `features/workflow/formulaBox.ts`, what it comes to on the test data from `Http/Controllers/Workflow/FormulaCheckController` (a `RunScope` of `useTestData`'s `runData`, the test values of env)

### Connections (CMP-16)

- **Backend:** `Connection*Controller`, `Models/Connection`, `Support/Connections` (incl. the Telegram and LINE clients)
- **Frontend:** `features/connections`

### Dashboard (CMP-17)

- **Backend:** `DashboardController`, `Support/Dashboard` (`Waiting`: what waits on someone; `Glance`: a project at a glance and its activity; `Previews`: the recent cards' pictures)
- **Frontend:** `pages/dashboard`, `features/dashboard` (WaitingList, ProjectCard, ProjectGlance, ActivityFeed, RecentCard)

### Agent access, MCP (CMP-18)

- **Backend:** `Mcp/Servers` (both servers build from `Toolset` and `Instructions`), `Mcp/Tools`, `Mcp/Scopes.php` (what a key may do, part by part: the tools it is offered), `Http/Controllers/Settings/McpController`, `pages/settings/Mcp.vue`, `components/settings/KeyAccess.vue`

### Account (CMP-19)

- **Backend:** `Http/Controllers/Settings`
- **Frontend:** `pages/settings`, `pages/auth`, `features/account`

### Tickets (CMP-38)

- **Backend:** `Http/Controllers/Ticket`, `Models/Ticket`, `Support/Tickets` (a bug's browser check; `CodeRefs`, the commits it was found and fixed in)
- **Frontend:** `pages/tickets`, `features/tickets`

### AI agents (CMP-39)

- **Backend:** `Http/Controllers/Agent`, `Models/Agent`, `Support/Agents`
- **Frontend:** `pages/agents`, `features/agents`

### Knowledge (CMP-40)

- **Backend:** `Http/Controllers/Knowledge`, `Models/Knowledge`, `Support/Knowledge`, `Jobs/ReadKnowledge`
- **Frontend:** `pages/knowledge`

### Product (CMP-41)

- **Backend:** `Http/Controllers/Product`, `Models/Product`, `Support/Product`
- **Frontend:** `pages/product`, `features/product`

### Content planner (CMP-42)

- **Backend:** -- (a demo, through workflows)
- **Frontend:** `pages/demo/Planner.vue`, `features/planner`

### Browser checks (CMP-44)

- **Backend:**
    - `Http/Controllers/Browser`
    - `Models/Browser`
    - `Support/Browser` (`SuiteVersions` a suite's versions, `StepTimings` how long each step took, `Limits` time limits; a suite an admin let onto the local network, `BrowserSuite::local()`, its proxy in `docker/chrome/check-proxy.mjs` let past public-only -- the app as `http://web.:8080`)
    - `Jobs/RunBrowserChecks` (its own `checks` queue and `checks-worker`, so a long demo never holds up workflow steps)
    - a demo's films joined into one video: `Support/Browser/FilmJoin` (each check's latest film in the suite's order, a card each, fitted whole), `Jobs/JoinFilms` on the `media` queue, `Http/Controllers/Browser/BrowserFilmJoinController`, `features/browser/components/FilmJoin.vue` in `CheckRunView`; the media editor's title cards and fit-whole: `MediaEdit` (`card` pieces, `frame.fit`/`background`), `docker/media/render.mjs`, `components/media-editor` (Cut, Frame, timeline, preview)
    - a film at a glance: `Support/Browser/FilmFrames` (a picture every few seconds joined into one strip in the run's Drive folder, the caption up at each), made by `Jobs/MakeFilmFrames` on the `media` queue once a filmed run ends (or its page is opened); shown by `features/browser/components/FilmStrip.vue` in `CheckRunView`, and over MCP by get-browser-run's `frames`
    - `Events/BrowserRunChanged` (each run's progress, live on the suite's `checks.{suite}` channel)
    - device checks on Android phones and tablets: `Support/Device` (`DeviceCheck`, `Devices` who may, `Android` the only way to the `android` container, `docker/android`, overlay `docker/android/compose.yml`)
    - `Mcp/Tools/Devices`
- **The runner, in the `chrome` container:** `docker/chrome/check.mjs` is the entry `server.mjs` imports (a whole check, run or filmed, and stopping one). Its parts sit beside it as `check-*.mjs` -- flat, since the container copies only `/srv/*.mjs`:
    - `step` (the kinds, a step done, its pause), `act` (what each kind does), `plainly` (what went wrong, in words)
    - `find` (what a step names), `pointer` (drawn and held), `paths` (points, curves and SVG paths the pointer follows)
    - `page` (a page of its own, its sizes), `proxy` (public addresses only), `journal` (what a page meets, for admins)
    - `look` + `things` (what is on a page, read inside it), `media` (films as MP4, waits cut, sound, a microphone's WAV), `limits` (step and check times), `live` (pages built on by clicking)
- **Frontend:** `pages/checks`, `pages/admin` (test runs), `features/browser`:
    - `steps.ts` (each step kind, its fields, groups, keys, devices), `say.ts` (a step in words, as `BrowserCheck::say`), `types.ts` (checks, runs, suites, pages and what is on them)
    - `composables/`: `useSuiteSave` (a suite kept as it is written), `useSuiteRuns` (the run shown, starting and stopping one, the `checks.{suite}` channel)
    - `components/suite/` (the list, a suite's header, its checks -- `CheckRow` each -- and its runs), `components/build/` (Build by clicking: start, toolbar, page bar, steps so far), `components/steps/` (a step's fields, its film and timeout)
    - `ChecksPanel`, `BuildDialog` and `StepsEditor` put them together

### What MCP reaches beyond each app's own tools

- `Mcp/Tools/Knowledge`, `Agents`, `Connections`, `Guide` (bases `KnowledgeTool`, `AgentTool`, `SpaceTool`); `Drive/{GetTranscript,TranscribeFile}`, `Notes/ShareNote`, `Exercises/ShareExercise`. A new folder of tools needs its part in `Mcp/Scopes.php`, or a key with its parts chosen never sees it.

### Guide (CMP-45)

- **Backend:** `GuideController`, `Support/Guide`
- **Backend:** topics are `resources/guide/<order>-<slug>.md`, parts in a folder of that name, grouped by `Guide::SECTIONS`; a new topic goes in a section there
- **Frontend:** `pages/guide`, `features/guide/GuideNav.vue` (search, sections, parts), `features/browser/tours.ts` + `tour.ts` (Show me, its pace)
- **Pictures and films:** `public/images/guide`, taken by `tests/e2e/guide-shots-more.mjs`, `guide-examples.mjs` (finished things) and `guide-videos.mjs` (the tours), on guide@example.com

### Demos and labs

- **Backend:** `Http/Controllers/Demo`
- **Frontend:** `pages/demo`, `features/labs`

### Boards, inside

`resources/js/features/boards/`:

- **`model/`:** What an item is: items, geometry, layers, rows, shapes, styles, templates, guides; `connectors/` (one connector: `ends`, `elbow`, `paths`, `jumpers`, `heads`, `labels`, `hops`, `types`) and `routing/` (a board's lines routed together: `obstacles`, `search`, `round`, `lanes`, `labels`, `boxes`), each read through its `index.ts` `palette.ts` is the colour pickers' presets on their own (re-exported by `items.ts`), for a picker off a board -- a note's 3D model, a design -- that should not load every symbol and part with `items.ts`.
- **`drawing/`:** How items are painted wherever a board is drawn (editor, render, note embeds): BoardView and BoardNode; BoardItem, which picks how each item is drawn; `kinds/` with a component for each bigger kind (frame, picture, video, symbol, library shape, connector, label); `itemLook.ts` for colours, edges and effects; labels, paint, blur, pictures, videos, theme; `sketch.ts` + `kinds/SketchShape.vue` for lines drawn by hand (Rough.js, seeded by the item's id), `fonts.ts` for the handwritten fonts (self-hosted, Thai hand after each)
- **`canvas/`:** The editor: BoardCanvas puts its composables together, with its bar, zoom, others' pointers, the inspector down the right (`BoardInspector`), layers and shape panels (ShapeLibrary the tool bar, `ShapeFlyout`, `shapeEntries.ts`). `useBoard` holds the items, with `useHistory` and `useSelection` (`sampleBoard` the demo board); `useDrawing` drawing, the eraser and the marquee; `useItemDrag` moving, snapping and resizing; `useWheel` zoom and pan; `useConnectorRoutes`, `useCircuitEditing`, `useSlides` (kept arranged), `useSelectionActions`, `usePageHeight`, `useGrid`, `useLayerDrags`, `useFitOnOpen`; and camera, gestures, shortcuts, sync, panels, placing, the frame menu, resize handles (`useTransformer`) and drawing only what is on screen (`useOnScreen`); a floor plan's side of it (`useFloorPlan`); and `kindParts.ts`, what only some kinds of board use (a floor plan's tools and panels, a circuit's breadboard and part in 3D, a CAD sheet's panel, a prototype's bars, the house in 3D, the circuit-from-text dialog) as async components, with `useKindParts`, which `pages/boards/Show.vue` waits on so a board of that kind opens whole. A new part used by one kind of board goes there, not as a static import in BoardCanvas
- **`inspector/`:** The side panel: InspectorPanel picks the sections that apply; each section is its own component (item actions, part, colours, label, picture, geometry, board, look, hand-drawn, connector, structure), with the pickers and icons they use
- **`deck/`:** Slides: the deck's look (designed themes' masters per kind of slide, their art drawn by `drawing/kinds/SlideArt.vue`; the `DeckDesigns` gallery with `DeckThumb` pictures), layouts, presenting (`useShow`, `usePresenting`), animations and transitions (`build.ts` the rules, `useBuild` playing them, `SlideAnimations` / `ItemAnimation` / `StepRow` in the panel), the present bar and notes (`PresentControls`), the presenter window
- **Export as SVG, or with nothing behind it (#207):** `drawing/exportSvg.ts` (the stage drawn again into svgcanvas's pretend 2D context; adds shadows, letter spacing, blends, fades placed on baked paths, pictures and served fonts carried in), `BoardView` `clear` + `svg()`/`png()`, `pages/boards/Render.vue` mode `export` (says the file on `data-run-done` for Chrome's `/run`), `Support/Board/BoardRender::file`, routes `boards.svg` and `boards.png?clear=1`, MCP `export-board` (keeps the file in the space's Drive); suite `board-export-svg.mjs`
- **Words bent, leaning and fading through colours; items slanted (#208):** `drawing/curve.ts` (`arcFor`, `onArc`: the arc as long as the words), `labels.ts` `drawCurved` (a letter at a time, the fade moved to each letter; graphemes kept whole), `labelFontStyle` (italic), `paint.ts` `wordsPaint`/`wordsFade` (`colorStops`, `colorAngle`, old `colorTo`), `BoardItem.vue` `lean` (drawn upright inside a sheared group, so the item's box is unchanged), `inspector/FadeStops.vue` (a fade's colours, shared by fills and words); PHP `BoardItems::LOOKS`/`STOPS`/`FLAGS`; suite `board-words.mjs`
- **An SVG in as shapes (#209):** `pen/svgShapes.ts` (pure: viewBox, transforms, `<use>`/`<symbol>`, attribute/class/style looks, linear and radial fades, text; unit tests in jsdom), `canvas/usePictures.ts` `addSvg` (grouped, fitted like a picture; toast "Keep as one picture"/"Back to shapes" via `board.swap`); Mermaid stays a picture; suite `board-svg-in.mjs`
- **Words into paths; shapes merged, cut and overlapped (#210):** `model/outlines.ts` (`itemOutline`: a shape's outline on the board, slant and rotation applied; `shapeOpsFor`; `piecesOf` and `fadeSlice` for Break apart), `drawing/wordOutlines.ts` (opentype.js over the served fonts' WOFF files -- Arial/Times/Courier as Arimo/Tinos/Cousine -- `outlineWords`, `textsToPaths` for an SVG's `<text>`), `drawing/exportSvg.ts` `wordsOfNode` (one item drawn into svgcanvas, its words outlined), `canvas/useShapeOps.ts` (Turn into paths, Break apart, and paper.js `unite`/`subtract`/`intersect`/`exclude`, one `board.swap`), buttons in `inspector/ItemActions.vue`; SVG export `outline=1` ("Words: As shapes"); suite `board-shape-ops.mjs`
- **Fonts of one's own (#211):** a font file in the space's Drive, written on items as `fontFamily: "font:<ref_id>"` (`Typeface`, `isOwnFont`, `fontCss` in `model/items.ts`); `drawing/ownFonts.ts` (the registry the board page and the render page fill from `fonts` props), `drawing/fonts.ts` loads one as `zf-<ref_id>`; PHP `Support/Board/BoardFonts` (listing, signed links for the renderer, `PATTERN` for MCP), `get-board` lists them; picker in `inspector/LabelSettings.vue` (Add a font…); outlined by `wordOutlines.ts`, carried in SVGs by `exportSvg.ts`; suite `board-own-fonts.mjs`, `tests/Feature/BoardFontsTest.php`
- **Boards on a phone (#213):** `BoardCanvas` `looking` (touch screen under 768 px: one finger slides, taps pick nothing, tools and panels hidden; Edit/View in `BoardBar`), `canvas/useGestures.ts` (a pinch never moves a shape: a drag begun or begun again under two fingers is stopped and undone, items only); suites `board-phone-view.mjs`, `board-mobile-zoom.mjs` (each frame at 20–190% on a phone against its PNG)
- **`pen/`:** The vector pen and SVG path data
- **`circuit/`:** Circuits: symbols (`symbols.ts` over `symbolLibrary`, `symbolGeometry`, `symbolWords`), layout (`layout.ts`: `layoutParts`, then `layoutWires`), nets (`nets.ts`), solving, logic, and `useBoardCircuit` for a circuit live on a board. A part on a running bench is drawn by `drawing/kinds/SymbolShape.vue` with `PartRun.vue` and `partLight.ts`; a Play action is picked by `inspector/play/ActionPicker.vue` with `actionKinds.ts` and `SaveToTable.vue`
- **`lib/`:** JSON shared with PHP (shapes, styles, icons, templates, deck, animations)

### Chats and workflows, inside

- **`features/chat/`:** `conversation.ts` (a room's messages as turns, days and albums), `types.ts`; `composables/` for a room live (`useRoomLive`), scrolling, older messages, sending, faces; `components/` for the room's header, each message and its parts, the composer and what can be attached, the inbox desk, and the dialogs
- **`features/workflow/`:** `canvas.ts`, `steps.ts` (each step's icon and colour), `types.ts`; `composables/` for the editor's space, its canvas, the step palette, switching on and off, step samples and saving (`useWorkflowSave` on the shared save); `components/editor/` for the canvas, the step panels, save status, problems, the published badge and the conflict dialog; a step's settings: `StepSettings` hands each to `SettingPick`, `SettingRoom`, `SettingFolder`, `SettingCron`, `SettingHook`, `SettingLibraries` or `SettingText` (`StepSettingsHead` above, `StepMore` below; `settings.ts` `holds`, `useSettingsWidth`, `useConnectionModels`)

### Big screens, inside

Each screen keeps its shell and how it is wired; each section, tab, panel or tool is its own component, and a job's state and logic its own composable.

- **Tickets (`features/tickets/`):** `TicketView` is built from `TicketHead`, `TicketReasonAsk`, `TicketDescription`, `TicketSteps`, `TicketGallery`, `TicketActivity`, `TicketSide` and `TicketFactSheet` (a phone's); `composables/` `useTicketSave`, `useTicketFacts` (one-click facts and the reason asked), `useTicketMedia`, `useTicketActivity`
- **Parts page (`features/parts/`):** `list.ts` (every part, one entry a family, and the symbols), `PartsNav` (a phone's list, a desk's column), `PartSymbol`, a part's `PartLook`, `PartAbout`, `PartValues`, beside the editors; `pages/parts/Index.vue` holds the part picked and its address
- **A design's page (`features/designs/`):** `components/` `DesignExport` (a model put in the Drive by `composables/useModelToDrive`, shared with `assembly/PartsToMake`), `PreviewTools`, `DesignViewTools`, `DesignPalette`, `DesignProblems`, `DesignSaveState`, `DesignConflictDialog`, `SystemPartNote`, `DesignSliders`; `composables/` `usePreviewViews`, `useUndoKeys`, `useDesignLive` (others' saves followed), `usePartLine` (a part's line edits, for PartPanel)
- **Photo editor:** `lib/photo/` -- `edit.ts` (what an edit is: turns, flips, crop, ratios), `marks.ts` (marks and their key), `pixels.ts` (hidden areas, light; `adjustPixels` runs everything below in order), `render.ts` (drawn and saved), and an expert's settings: `expert.ts` (what they are, cleaned of defaults), `grade.ts` (tone in linear light, colour by hue), `curves.ts` (curves, levels), `detail.ts` (sharpening, noise), `histogram.ts`, all from `index.ts`; `components/photo/`: `PhotoEditor` (opening, saving, tabs) with `PhotoCropPanel`, `PhotoAdjustPanel` (its fold `PhotoExpertPanel`, with `PhotoHistogram`, `PhotoCurvesPanel` on `PhotoCurveEditor`, `PhotoHslPanel`, `PhotoDetailPanel`, `PhotoExpertSlider`), `PhotoMarkPanel`, `PhotoSaveBar` (its fold `PhotoExportFold`); `PhotoStage` on `stage.ts` and `composables/useStage{Preview,Boxes,Marks,Key}`; undo in `composables/usePhotoHistory`
- **Video and sound editor (`components/media-editor/`):** `MediaEditor` with a component a tool (`MediaCutTool`, `MediaWordsTool`, `MediaFrameTool`, `MediaSoundTool`), `MediaSaveButton`, `MediaPreview`, `MediaTimeline`; `pieces.ts` (pure edits at the playhead), `useEditHistory` (undo), `useMediaSave` (made, and followed); folded expert controls in `MediaExpertFold`: `MediaGradeControls` and `MediaTransitionControls` (in the Cut tool), `MediaSoundExpert` (in the Sound tool), `MediaExportTool` (under every tool). `docker/media/render.mjs` makes it: `render.golden.json` + `render.test.mjs` hold an edit without expert settings to the same ffmpeg arguments as ever; `docker/media/grade.mjs` (+ `grade.test.mjs`) works out a piece's colour for render and, as its exact copy `lib/mediaGrade.mjs` (+ `mediaGrade.test.ts`, which fails if they differ), for the preview's SVG filter. `lib/mediaEdit.test.ts` covers overlaps and what is not kept
- **The Lab's Live tab (`features/lab/live/`):** `LiveLine` (the line drawn), `LiveReading` (the result), `LiveFixes` ("Not right?"), `useBandReader` (the reading loop), `useTaught` (what the browser keeps), `said.ts`, beside `resistor.ts`, `useCamera.ts`, `hands.ts`; `components/LabLive.vue` wires them
- **The Lab's Animation (`features/lab/components/LabAnimation.vue`):** the page, with `LabAnimationCutout.vue` the 2D cut-out; `features/lab/animation/` `figure.ts` (its joints, poses, the animation it starts with, its colours), `figure3d.ts` (the lit studio, the drawn figure's outlined pieces), `useActing.ts` (acting it out in front of the camera); its dev-only `window.__labAnimation` hook stays in the page
- **The Lab's Animation walk (`features/animation/`):** `gait.ts` is what the app takes (`walkKeys`, `PACE`, `PACES`, `speedAt`); the walk is `walking.ts` (feet placed and rolled heel to toe, the hips' path and the pelvis from measured walking, then the legs solved to the feet, the keys thinned), on `gaitData.ts` (the measured strides as tables, Fukuchi, Fukuchi & Duarte 2018, CC BY 4.0; generated by `~/zyrenn-lab-work/gait-data/scripts/gen_ts.py`) and `legs.ts` (the person's legs and skinned soles as `person.ts` poses them, without three.js, and the solve that puts a foot at a point, straight and level); `components/LabAnimationWalk.vue` is the panel

## Shared parts (CMP-20)

Built once, used from several features. Change one with its "impact" in the
product tree in front of you.

- **Folders and filing (CMP-21):** `FolderController`, `Http/Controllers/Concerns/BrowsesFolders` (also `picker()`, a note's chooser of boards, designs, exercises and trips, and `deleted()`, a thing deleted and back to its folder), `Support/Folders.php` (also what a folder's zip is called and where each thing goes in it, a project's name first: `Folders::exported`, for the notes and Drive zips), `components/folders`, `lib/exporting.ts`
- **Ownership and roles (CMP-22):** `Models/Owner.php`, `Models/Concerns/{BelongsToOwner,OwnsContent}` (`BelongsToOwner` also gives the `of($owner)` scope), `Policies/ContentPolicy` (`MODELS`, what it covers; AppServiceProvider registers it from there), `Http/Controllers/Concerns/ActsForOwner`
- **Presence, live updates (CMP-23, 24):** `Support/Live/Live.php`, `Support/Live/Listed.php` (lists that follow a space), `app/Events`, `composables/usePresence.ts`, `composables/useSpaceChanges.ts`, `lib/live.ts`, `lib/restWhenHidden.ts` (sockets let go in a hidden tab; `useSocketState` / usePresence `missed` catch up)
- **Co-editing (CMP-25):** `collab/` (Hocuspocus + Yjs), `Support/Live/Collab.php`
- **Deploying, and open pages updated:** `bin/deploy` (build, restart collab, then `php artisan app:updated`), `Events/AppUpdated.php`, GET /version, `lib/appUpdates.ts` (reloads an older page at a quiet moment; `holdAppUpdate` for what must not be cut off)
- **Versions of a note or a board:** `Http/Controllers/Concerns/PinsVersions` (pin, unpin, label), `Models/Concerns/HasSnippet` (a search result's quote of `plain_text`: notes, boards, trips)
- **Shared by a link (notes, exercises):** `Models/Concerns/SharedByLink` (`share(bool)`: its token made once, kept while shared), used by `NoteShareController`, `ExerciseShareController` and the MCP `Mcp/Tools/Concerns/SharesThing` (share-note, share-exercise)
- **A person's own chat room for alerts:** `ChatRoom::personal($user, $key, $title)` -- "Workflow alerts" (`Support/Workflow/Alerts`), "Browser check alerts" (`Support/Browser/CheckAlerts`), "Thing alerts" (`ThingAlerts::roomFor`)
- **Saved with a check for someone else's change (CMP-46):** `Models/Concerns/KeepsRevisions`, `Http/Controllers/Concerns/SavesRevisions`, `composables/useRevisionedSave.ts` (trips, workflow drafts, designs), beside `composables/useFieldsSave.ts` (a page saving its own changed fields: notes, boards); the same again is no change: `Support/Json::same` (jsonb reorders keys), `sameness()` on the page
- **Words a box fills in for itself ({name}, {n}…):** `components/common/InsertWords.vue`, a button per word put in where the cursor was (as typed: input and change heard); used by saved replies (`SavedReplies.vue`) and a deck's header and footer (`DeckSettings.vue`); suites `inbox.mjs`, `board-deck.mjs`
- **A circuit written as text, in the code editor (#177):** `features/boards/circuit/circuitLanguage.ts` (colours, `circuitCompletions`: what a part can be after `NAME:`, a part's pins after `R1.`, parts and nets at a wire's end; `problemLine` marks a parse error's line), language `circuit` in `lib/codeEditor.ts`; used by `CircuitTextDialog.vue`, Circuits › New from a diagram (`pages/circuits/Index.vue`, with its examples picker) and `features/circuits/WiringGuide.vue`; suites `circuit.mjs`, `circuits-from-diagram.mjs`
- **A robot's joint changed without its text (#177):** `features/robots/components/RobotJointEdit.vue` in RobotPanel's Joints (folded: pick a joint, its ends, motor, torque, speed, `by`), kept through `robotEdit.ts` `setRobotLine` + `writeJoint`; robot words offered and coloured in the code view by `designs/lang/highlight.ts` (`ROBOT_WORDS`); suite `tests/e2e/robot-joint-edit.mjs`
- **A schedule picked, not written:** `SettingCron.vue` (usual times; Something else… = one row per time, `CronRow.vue`: how often, days, time via `lib/cronPlan.ts`, or each part via `CronParts.vue` + `lib/cronFields.ts`, the cron line folded under "As a cron line"; "+ Add another time" where the setting says `several`, kept as one line per time); several lines run by `Inbound/Schedules` (any due, once a minute), checked by `Definition` (at most 10), read back by `Support/Workflow/CronSaid` (`lines`, `words`: plain words for ranges, steps and lists); suite `tests/e2e/cron-said.mjs`
- **A Drive file shared by link, until a date:** `drive_files.share_token`/`share_until` (migration 2026_11_08_130000), `Drive\DriveShareController` (store for 1d/7d/30d/always, destroy, public `shared/files/{token}`: 410 once ended), `DriveFile::shared()` in its `card()`; `features/drive/components/FileShareDialog.vue` from FileCard's menu and the Spreadsheets page's Share; tests `DriveShareTest`, `tests/e2e/drive-share.mjs`
- **Shared things sent by email:** `components/common/ShareByEmail.vue` (sender picked when more than one, the last kept in localStorage; a Drive file attached or by its link) inside `FileShareDialog` and `ShareLinkDialog` (notes, exercises, exercise folders, given `email` routes); `ShareEmailController` (`*.email.senders` GET, `*.email.send` POST, throttled 10 a minute); `Support/Sharing/ShareByEmail` (senders: the user's own `smtp` connections plus the project's for its editors; addresses, at most 20; attached up to 15 MB; sent through `SmtpTransports::of`/`sender`, shared with the `mail.send` step); tests `ShareByEmailTest`, `tests/e2e/share-email.mjs`
- **What the app said went wrong in a JSON answer:** `lib/utils.ts` `serverSaid` (its first error, or its message), used by the browser checks' calls, the Drive's selection, the media editor and system parts
- **A picker's list found by what is typed:** `composables/useSearchedList.ts` (the design and exercise pickers)
- **Choosing several in a list:** `lib/selection.ts` (ticks, Shift ranges, all of what is shown; pure, tested), `components/common/SelectTick.vue`, `components/common/SelectionBar.vue` (the Drive's; Tables still has its own `BulkSelectionBar.vue`)
- **Formula engine (CMP-26):** `Support/Formula`
- **Media picker and viewer, photo editor (CMP-27, 28):** `components/media` (with `VideoPlayer`, the one player wherever a video plays -- its full screen `useFullscreen`, taps `useVideoTaps`, nothing-to-see `VideoProblem` -- and `SoundPlayer`, both scrubbing their timeline by `useScrubBar`), `components/photo`, `lib/photo/`
- **Place search and map (CMP-29):** `Support/Maps`, `components/map` (`picking.ts`: a map's clicks, addresses, clickable layers and point labels, for Maps, trips and a table's map), `lib/maps.ts`
- **DXF read in:** `lib/dxfRead.ts` (a DXF's code/value pairs, arcs and bulged polylines as points, so finely a turn), for the Laser's `features/cad/dxfIn.ts` (72 a turn) and a floor plan's underlay, `exchange/dxfUnderlay.ts` (48)
- **Mermaid diagrams (CMP-30):** `lib/mermaid.ts`, `lib/erTidy.ts`
- **Print, PDF and pictures (CMP-31):** `Support/Chrome/Chrome.php` (the only way to the `chrome` container, `docker/chrome`), `lib/printReady.ts`, `lib/onThisPage.ts` (a dev asset's address the renderer can reach)
- **Markdown (CMP-32):** `Support/Markdown`
- **AI client (CMP-33):** `Support/Ai`
- **Safe outside requests (CMP-34):** `Support/Outside` (RemoteDownload, HostAddress)
- **Row values (CMP-35):** `Support/Table/RowValues.php`
- **Activity record (CMP-36):** `Support/Audit`, `features/audit`
- **The app's own settings, set by its admins:** `Models/AppSetting.php` (by key, through the cache), e.g. the most browser checks may wait (`Support/Browser/Limits.php`)

## Kept in both PHP and TypeScript

The server works these out to check what an MCP client sends, the canvas to
draw it; each pair must agree. Data they share is JSON both read; cases they
are both tested on are in `tests/fixtures`.

| What                                                                                     | PHP                                                                   | TypeScript                                                                                                                                |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Label fitting, rich text                                                                 | `Support/Board/LabelFit.php`                                          | `features/boards/drawing/labels.ts` (shared cases: `tests/fixtures/rich-text-runs.json`)                                                  |
| Table and class rows                                                                     | `Support/Board/BoardRows.php`                                         | `features/boards/model/rows.ts`                                                                                                           |
| Hand-drawn look, fonts                                                                   | `BoardItems::{FONTS,sketchable}`, `LabelFit` (hand/marker widths)     | `model/sketch.ts`, `model/items.ts` (`FONT_FAMILIES`)                                                                                     |
| Layers                                                                                   | `Support/Board/BoardParts.php`                                        | `features/boards/model/layers.ts`                                                                                                         |
| Slides arranged, slide notes                                                             | `Support/Board/BoardSlides.php`                                       | `features/boards/model/slides.ts`                                                                                                         |
| A house described by its rooms                                                           | `Support/FloorPlan/FromRooms.php`                                     | `features/floorplans/samplePieces.ts` `fromDescription` (shared cases: `tests/fixtures/floorplan-descriptions.json`)                      |
| SVG paths                                                                                | `Support/Board/PathData.php`                                          | `features/boards/pen/pathData.ts`                                                                                                         |
| Shapes, styles, templates, deck                                                          | `Support/Board/{Shapes,Styles,Templates,Deck}.php`                    | `features/boards/model/*`, `deck/deck.ts`; data in `features/boards/lib/*.json`                                                           |
| Device screen sizes                                                                      | `PrototypeController::SIZES`, `Board::DEVICES`                        | `features/prototypes/devices.ts` (`DEVICES`)                                                                                              |
| Note blocks with ids                                                                     | `Support/Note/NoteBlocks.php`                                         | `features/notes/lib/note-blocks.json`, `collab/prosemirror.mjs`                                                                           |
| YouTube links                                                                            | `Support/Note/YouTube.php`                                            | `lib/youtube.ts`                                                                                                                          |
| A ```table fence in a note                                                               | `Support/Note/NoteTables.php`                                         | `features/notes/components/TableBlock.vue` (`KEYS`)                                                                                       |
| A ```exercise fence in a note                                                            | `Support/Note/NoteExercises.php`                                      | `features/exercises/lib/exercises.ts` (`readFence`, `writeFence`)                                                                         |
| An exercise's blanks, `[[I \| current]]`                                                 | `Support/Exercise/Blanks.php` (`parts`, `looksNumber`)                | `features/exercises/lib/blanks.ts` (shared cases: `tests/fixtures/blanks.json`)                                                           |
| A number column's allowed values, a words column's longest, a column that takes each value once (`limits.unique`), and the words refusing one | `Support/Table/TableLimits.php` (`refusal`, `longestOf`, `uniqueOf`, `takenBy`, `repeated`, `check`) | `features/tables/lib/limits.ts` (`refusal`, `longestOf`, `uniqueOf`, `takenBy`, `repeatedIn`, `repeatsOf`); a unique column's typed cells commit as they are left (`composables/useCellCell.ts` `typedInto`) |
| A trip stop's cost in the trip's own currency, at its rate                               | `Support/Maps/TripDocument.php` (`rateOf`, `totals`)                  | `features/maps/lib/trip.ts` (`rateOf`, `costInTrip`)                                                                                      |
| A ```toc fence's levels, which headings it lists                                         | `Support/Note/NoteToc.php`                                            | `features/notes/lib/toc.ts` (same cases: `NoteTocTest`, `toc.test.ts`)                                                                    |
| 3D model files                                                                           | `DriveFile::MODEL_EXTENSIONS` (the `model` kind)                      | `lib/models.ts` (`MODEL_EXTENSIONS`)                                                                                                      |
| A design's text                                                                          | `Support/Design/DesignText.php`                                       | `features/designs/lang/parse.ts` (shared cases: `tests/fixtures/designs.json`)                                                            |
| A workflow step's height                                                                 | `Support/Workflow/Layout::heightOf` (Tidy up lines up middles)        | `features/workflow/components/editor/StepNode.vue` (its `minHeight`)                                                                      |
| A workflow step's ways out, and its error path                                           | `Support/Workflow/NodeTypes::outputsOf`, `waysOutOf`, `ERROR`         | `features/workflow/steps.ts` (`outputsOf`, `ERROR_WAY`)                                                                                   |
| A spreadsheet's edits (op names and what each takes)                                     | `Support/Spreadsheet/SheetEdits` (`OPS`)                              | `features/sheets/lib/types.ts` (`Edit`)                                                                                                   |
| A media edit's length with transitions, CRF ranges                                       | `Support/Drive/MediaEdit` (`duration`, `CRF`)                         | `lib/mediaEdit.ts` (`total`, `CRF`), `docker/media/render.mjs` (`totalOf`)                                                                |
| A part's record (resources/parts/<name>)                                                 | `Support/Board/Parts` (Symbols, get-part)                             | `features/circuits/catalogue.ts`, `designs/system/index.ts`; Node on the server through `collab/ts-loader.mjs` (eager `import.meta.glob`) |
| How a part's value is marked (bands, code, print) and its series                         | `Support/Board/Markings` (get-part `value`)                           | `features/circuits/markings.ts` (the Lab's band reader too); shared cases in `tests/fixtures/markings.json`                               |
| Chords by name and how they are played (Music)                                           | `Support/Music/Chords` (update-song `chords`)                         | `features/music/lib/chords.ts`; shared cases in `tests/fixtures/chords.json`                                                              |
| Drum patterns and a fill (Music)                                                         | `Support/Music/Patterns`                                              | `features/music/lib/patterns.ts`; both read `features/music/lib/patterns.json`                                                            |
| Bars copied, tempo changes, humanize (Music)                                             | `Support/Music/SongContent` (`copy`, `tempos`, `seconds`, `humanize`) | `features/music/lib/edits.ts`, `features/music/lib/tempo.ts`                                                                              |

## Outside the app

- **`docker-compose.yml`:** the base stack. Services that run the app's own code share `x-app-image` (the image
  and the checkout), and those that wait for the app share `x-beside-app` too.
- **`docker/<service>/`:** each service's Dockerfile, code and settings, and its overlay as `compose.yml` when it is
  optional (android, arduino, dino, layout, ocr, ollama, traefik, tts, video, whisper); `.env` `COMPOSE_FILE` names the
  overlays a machine loads. `docker/traefik/proxy/` is the shared Traefik proxy itself. `docker/init.sh` readies
  a checkout, and `docker/runlog.py` logs long runs.
- **`bin/`:** `deploy` (build, restart, tell open pages), `setup.sh` / `setup.ps1` (first run on a fresh clone).
- **`collab/`:** the live co-editing server (Node), run by compose from the checkout.

## Adding something

- **A workflow step:** its definition in `Support/Workflow/Kinds/`, a file for each group or service, most
  built with `Kinds\Kind::of()`:
    - the app's own groups: `Flow` (start, data, logic), `Triggers` (all that start a run by themselves),
      `Zyrenn` (chat, tables, Drive, browser runs, pictures, tickets, notes, designs), `Ai`, `Web`,
      `Common` (feeds, CSV, dates, numbers, text, hashes, Slack and Discord webhooks), `Mail`
    - a service's: `Stripe`, `Github`, `Telegram`, `Line`, `ThaiPay`, `Scb`, `Bbl`, `Gateways`, `Promptx`,
      `Cloudflare`, `Hosting`, ... -- listed in order in `ServiceKinds::all()`; the app's groups in
      `NodeTypes::build()`. The order there is the palette's and MCP's.
    - `runs` names the class that runs it, in `Support/Workflow/Steps`. What steps share: `$step->connection([...])`
      and `$step->needs()` (StepContext), `StepFailed::cutOff()`/`neverLeft()`, `Steps/ServiceCalls` (JSON calls,
      an answer's `body()` and what a refusal `said()`, a form's yes/no), `ThaiPayCalls`, and `LineApi`/`TelegramApi`/`MetaApi` for each platform. A service's
      one-endpoint steps (its "API" palette part) are `Api/Services/*`, built from `Api/Fields::path/query/body`;
      server hosts extend `Api/Hosted`.
    - A step that gives out only what is new remembers what it gave in `Support/Workflow/Seen.php`. A step's
      icon and colour for its group: `features/workflow/steps.ts`.
- **A connection kind:** its fields in `Support/Connections/Services/{Platforms,Tools,Cloud,Http,Messages,Payments}.php`;
  AI presets, the webhook secret and the rules stay in `Support/Connections/Services.php`.
- **An MCP tool:** the class in `Mcp/Tools/{Feature}/`, listed once in
  `Mcp/Servers/Toolset.php`, in the folder of the part a key allows it by
  (`Mcp/Scopes.php`: a name starting List/Get/Search only reads); anything clients must know goes in
  `Mcp/Servers/Instructions.php`. A tool about one thing finds it through its base class: for things kept
  in folders `FiledTool::asked()` (by "ref_id" alone; else `find()` + `notFound()`), `updateRules()`,
  `moveArgument()` and `refile()` for an update; `ThingTool`, `AgentTool` and `DriveTool` have their own
  `notFound()`. Whole tools shared by kind are `Mcp/Tools/Concerns` (`ListsThings`, `ListsFolders`,
  `DeletesThing`, `SharesThing`).
- **Something the picture model does:** a route in `docker/dino/server.py` (DINOv2, loaded by
  `docker/dino/compose.yml` on a machine with a GPU, on when `DINO_URL` is set), asked through
  `Support/Dino/Dino.php`; the workflow steps on it are the Pictures group (`picture.*`).
- **Something speech-to-text does:** `docker/whisper/server.py` (whisper.cpp from Prism, loaded by
  `docker/whisper/compose.yml`, on when `WHISPER_URL` is set), asked through `Support/Whisper/Whisper.php`.
  Which model hears what (Thai to `STT_THAI_MODEL` in 10 s pieces, the rest to turbo whole), the pieces and
  stopping whisper-cli when the asker leaves are in server.py; what it said over is taken out in
  `Support/Whisper/Repeats.php`.
- **Something about downloading a video from a link (the Lab's Videos tab, #185):** `docker/video/server.py`
  (yt-dlp, Deno for YouTube, ffmpeg; from AcadeSK's vdo_downloader; `docker/video/compose.yml`, on when
  `VIDEO_URL` is set), asked through `Support/Video/VideoDownloader.php`. `Http/Controllers/LabVideoController`
  (look, start, stop, the list), `Models/Lab/VideoDownload` (table `video_downloads`), `Jobs/DownloadVideo` (on
  the media queue: asks once, keeps the progress, comes back a second later; the finished file into the
  person's Drive, `Downloads`). Page: `features/lab/components/LabVideos.vue`, calls in `features/lab/api.ts`.
  Tests: `tests/Feature/LabVideoTest.php`, `tests/e2e/lab-videos.mjs`.
- **Something the text reader does (Tesseract, a PDF's own text):** `docker/ocr/server.py` (on when `OCR_URL`
  is set), asked through `Support/Ocr/Ocr.php`; AcadeSK's Thai clean-up is its `clean()`.
- **A spreadsheet format, or something about reading or changing one:** `Support/Spreadsheet/Workbook.php`
  (`READERS` read by PhpSpreadsheet, `CONVERTED` made an xlsx first by `docker/office/server.py`, LibreOffice
  Calc headless, `docker/office/compose.yml`, on when `OFFICE_URL` is set, asked through
  `Support/Spreadsheet/Office.php`); a new edit is a case in `Support/Spreadsheet/SheetEdits.php` (`OPS`) and
  in `features/sheets/lib/types.ts` (`Edit`), described in MCP's `EditSpreadsheet`.
- **Something about Arduino sketches on a breadboard:** compiling is `docker/arduino/server.py` (arduino-cli
  and the AVR core, `docker/arduino/compose.yml`, on when `ARDUINO_URL` is set; one compile at a time), asked
  through `Support/Arduino/Arduino.php` by `POST /arduino/compile`; running is in the browser,
  `features/circuits/arduino/` (avr8js: `uno.ts` the chip and its pins, `index.ts` compileSketch
  and runSketch paced to the wall clock). Its test programs are `fixtures/*.hex`, compiled from the `.ino`
  beside each.
- **A way of reading a document's layout:** a module in `docker/layout/methods/` (one shape for all:
  regions, text, Markdown, tables), measured by `docker/layout/run.py` + `score.py` over a test set and kept
  for the Lab by `php artisan lab:documents <dir>` (`Support/Layout/Examples.php`); the ones the
  `layout` service runs live (`docker/layout/compose.yml`, `LAYOUT_URL`, `LAYOUT_METHODS`) are asked through
  `Support/Layout/Layout.php`. The Lab's Documents tab: `features/lab/components/LabDocuments.vue`,
  `features/lab/documents/`. The service's one image holds PaddlePaddle and PyTorch (Paddle's cuDNN 8 in
  `/opt/cudnn8`), and lets go of one method's model before loading another's, since the 6 GB card holds one.
  A method's runs survive a lost or full GPU: `run.py` saves nothing for a page the GPU failed under and exits
  75, so the run is started again from that page; the same page failing twice is kept as its own error.
- **Something text-to-speech does:** an engine in `docker/tts/engines/` (speak(text, voice, lang)), served by
  `docker/tts/server.py` (`docker/tts/compose.yml`, `TTS_URL`), asked through `Support/Tts/Tts.php`;
  measured by `docker/tts/bench.py`; a film narrated by `docker/tts/narrate.py`.
- **A long run (measuring, learning a voice, narrating):** log it with `docker/runlog.py` (`RunLog(name,
total)`, `.item(...)` for each thing done, `.end()`): one JSON line each, with memory and GPU snapshots, in
  `storage/logs/runlogs` (`RUN_LOG_DIR`). Check one mid-run with `python docker/runlog.py status
storage/logs/runlogs [--watch]`. `RUN_LOG=0` turns it off, `RUN_FAIL_FAST=N` stops after N failures in a row,
  `RUN_SMOKE=N` does the first N only.
- **A voice of one's own:** `Models/Voice` (voices, voice_takes), `Support/Voice/Voices.php` (record, check,
  learn), `Jobs/CheckVoiceTake.php`, `voices:nightly` in `routes/console.php`; the learning itself is
  `docker/tts/train.py`; the sentences to record are `resources/js/lib/voice-sentences.json`. The Lab's Voice
  tab: `LabVoiceController`, `features/lab/components/LabVoice.vue`, `features/lab/voice/`.
- **Something the camera does live (the Lab's Live tab):** in the browser, no service: the camera is
  `features/lab/live/useCamera.ts`, the tab `features/lab/components/LabLive.vue`. Reading a resistor's bands
  is `features/lab/live/resistor.ts` (the colours along a drawn line, the body and bands, each colour named,
  the likeliest reading both ways round), tested on strips from real photos in `resistor-strips.json`
  (rebuilt by `~/zyrenn-lab-work/resistors/make_strips.py`); `tests/e2e/lab-live.mjs` plays a made-up
  resistor through Chrome's fake camera (`runBoard(..., { args })` adds launch flags).
- **Something the headless browser does:** a route in `docker/chrome/server.mjs`,
  asked through `Support/Chrome/Chrome.php`.
- **Something an Android device does:** a step kind in `docker/android/device.mjs` (`doStep`; reading
  the screen and finding things by their words in `docker/android/adb.mjs`), added to
  `BrowserCheck::KINDS`/`DeviceCheck::KINDS` and said in `BrowserCheck::say` and `features/browser/steps.ts`;
  asked through `Support/Device/Android.php`. Every setting a step changes is read first and put back
  (`SETTINGS` in device.mjs).
- **A call to Telegram or LINE:** through `Support/Connections/{Telegram,Line}.php`.
- **An arm moved by its tip (#164):** `name: tip at x, y, z on joint` read in `designs/lang/robot.ts` and `Support/Design/RobotText.php` (shared fixtures), `rig.tips`; the solver is `features/robots/ik.ts` (damped least squares over `chainOf`), used by `useRobot.reachTip`, the view's drag (`RobotView`), the **Tip** panel (`RobotTip.vue`), the `robot_tip` block (`program/{blocks,compile,run,arduino}.ts`) and the pick-and-place example (`program/examples.ts`). Hand driving: `handDrive.ts` (mapping, grips, recorder) + `RobotHands.vue`; the MediaPipe model is made in `lab/live/handModel.ts`, shared with LabHands.
- **What moves a joint for real (#166):** a joint line's `by PART` (`designs/lang/robot.ts`, `Support/Design/RobotText.php`); `designs/lang/robotDrives.ts` `undriven()` and `RobotText::undriven()` warn of a joint that moves with no Parts-library motor or servo named and isn't `motor none` -- shown by `DesignProblems`, `DesignBill` ("To buy"), `RobotPanel` (with **Moved by hand**) and MCP's design answer (`undriven`).
- **A limit on a run:** `Support/Workflow/RunLimits.php` (default, the admin's most in AppSetting `workflows.limits`, ceilings); a workflow's own in `settings.limits` (`Definition::normalize`), set in the editor's **Limits** (`features/workflow/components/editor/WorkflowLimits.vue`), the most on /admin/code (`CodeAdminController::limits`, `components/RunLimitsAdmin.vue`). Checked in `Engine` (steps at create/claim, KB after a step, minutes at claim and in `recover`), depth in `Ingest::fire` and `ForEachStep`. AI tokens (#162): `Support/Ai/Usage` reads what a host reports (`AiClient::stream` returns it from the generator, asking only `ASKED_FOR_USAGE` hosts; `complete` gives `usage`), `AskAi`/`AskAgent` keep it as `output.tokens`, `RunLimits::tokensUsed` adds a run up for the claim check and the run panel. Steps at once (#163): `Engine::settle` holds a ready step past `at_once` queued or running steps as Pending with `waiting_for` `turn` (`Engine::TURN`); `queue` clears it; the trigger's runs-at-once (start, releaseTurns) is apart.
- **Writing "Run code" (#177):** its code box is the shared `components/common/CodeEditor.vue` (`lib/codeEditor.ts`: `javascript` and a `python` StreamLanguage, `inCode` offers the test data's names as code via `asCode`); `SettingText.vue` shows it for a `code` setting with the step's `codeLanguage` (from StepSettings) and **Start from…** (`features/workflow/codeSnippets.ts`); suites `tests/e2e/run-code-editor.mjs`, `workflow-code.mjs`.
- **A library for "Run code":** added by an admin on /admin/code (`CodeAdminController`, `Support/Workflow/Code/{CodeLibraries,CodeSettings}`), kept in `code_libraries`; JavaScript ones are bundled by `docker/code/server.mjs` `/install` and loaded behind `require()` in `run.mjs`; Python ones are the Python runner's (`Code/PythonRunner`, `docker/python`).
- **Copies in a codebase found by jscpd (#195):** the step `code.copies` ("Code: find copies (jscpd)", `Kinds/Code.php`, run by `Steps/CodeSteps::copies`) reads a codebase zip through `Support/Code/Codebase` (Only/Not as the other Code steps) and sends the files to the `code` service's `/copies` (`docker/code/server.mjs`), which runs `docker/code/copies.mjs` -- jscpd in a process of its own, its memory store for up to 3 MB of text and its leveldb store above that, stopped at 140 s. `Support/Code/Copies` makes the call and the report; every copy is kept in the Drive as `<name>-copies.json`. Beside it, `code.pieces`/`fingerprint`/`similar` find renamed copies by fingerprints. Tests: `WorkflowServicesTest` (`test_jscpd_*`).
- **The services the step palette lists (#193):** each person's choice in `users.workflow_services` (null = every one), saved by `Http/Controllers/Workflow/WorkflowServicesController` (`workflows.services`), sent to the editor as `services`; a service is any group `NodeTypes::headings` puts under no heading (`NodeTypes::services`). In the editor: `composables/useChosenServices.ts`, `components/editor/StepPalette.vue` (hides the rest from its groups, Start a run and search; "N steps in services not listed · show") and `ServiceChooser.vue` (the ticked list, All/None/Connected). Test `WorkflowPaletteServicesTest`, suite `tests/e2e/workflow-services.mjs`.
- **A call to Stripe:** a step in `Support/Workflow/Steps/StripeCall.php` (defined in `Kinds/Stripe.php`; amounts in the currency's smallest unit, every make under the step's idempotency key); events arrive at `HookController::stripe`, shaped by `Envelope::stripe`.
- **Thai payments:** the shared pieces in `Support/ThaiPay/` -- `PromptPay` (a QR to pay by, EMVCo tag 29/30, drawn with GD), `SlipQr` (a transfer slip's QR read from its picture and parsed), `Banks` (the Bank of Thailand's codes), `Slip` (the one input every slip check takes, `Slip::input`, and the one shape it gives out, `Slip::shape`, with `fromBankRecord` for the banks' own record). Each service is a palette group of its own, defined in `Kinds/ThaiPay.php` (PromptPay with no account, EasySlip, SlipOK, RDCW, Thunder, TrueMoney, KBank, Krungsri) and `Kinds/Scb.php`/`Bbl.php`; run by `Steps/PromptPayStep`, `SlipCheck`, `KbankCall`, `KrungsriCall`, `ScbCall`, `BblCall`, sharing `Steps/ThaiPayCalls`. A bank's word that a payment came in arrives at `HookController::kbank`/`scb`/`bbl`, shaped by `Envelope::kbank`/`scb`/`bbl` into one payment shape. Connections are in the `payments` group of `Services`. The built-in Payments group (no account): `Steps/PaymentCheck` (a checked slip against what was asked; each slip taken once per owner in the `payment_slips` table), `SlipSigns` (signs of a fake slip), `PaymentRecords` (a statement matched to orders, a courier's COD payout; spreadsheets read by `ThaiPay\Sheet`, CSV or XLSX); `ThaiPay\BahtText` is baht in Thai words (data.number style baht); the Bank of Thailand is `Steps/BotCall`; templates in `Templates` (line-slip-check, line-promptpay-qr, kbank-paid-telegram, promptpay-refund). Plan and what is not yet tried for real: `.plan/thpay/plan.md`, `.plan/thpay/workflow-round.md`.
- **Thailand's town-plan zone at a point (DPT):** the step `dpt.zone` (`Kinds/Dpt.php`, `Steps/DptZone.php`) over `Support/Maps/TownPlan` (DPT's PLLU_VIEW map service through its Landuse Plan proxy, no login: city plan layer 4, then provincial layer 5, plan names layer 2; each point's answer kept half a year by lat/lng to 5 places, a new point one every `GAP` seconds across the app -- the step waits its turn -- and 15 minutes left alone after a 429) and `TownPlanZones` (the PL_USE codes' Thai names, colours and colour words, from DPT's legend, kept in the repo). Test `WorkflowDptZoneTest` (DPT's answers for four Khon Kaen points, faked).
- **A call to GitHub:** a step in `Support/Workflow/Steps/GithubCall.php` (defined in `Kinds/Github.php`); what GitHub sends arrives at `HookController::github`, shaped by `Envelope::github`.

## Expert controls, and where they went

The log of each is the note "Expert controls log" in project ZyrenN.

| Control                                                    | Where                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Table date filters, CSV import                             | `features/tables/composables/filterCompare.ts`, `lib/csvImport.ts`, `components/TableImportDialog.vue`, `TableRowController::import`                                                                                                                                                                                  |
| Board nudge, typed angle, align and space                  | `canvas/useShortcuts.ts`, `canvas/useSelectionActions.ts`, `model/alignment.ts`, `inspector/AlignActions.vue`, `inspector/GeometryFold.vue`                                                                                                                                                                           |
| A step's tries, HTTP wait                                  | `Support/Workflow/Definition::retrying`, `Engine::triesOf`, `editor/StepMore.vue`, `Kinds/Web.php`                                                                                                                                                                                                                    |
| Workflow versions                                          | `Support/Workflow/Versions`, `editor/WorkflowVersions.vue`, MCP `ListWorkflowVersions`, `RestoreWorkflowVersion`                                                                                                                                                                                                      |
| A failed run tried again                                   | `Support/Workflow/Again`, `Engine::again`, `WorkflowRunController::again`, `editor/RunAgain.vue`, MCP `RunWorkflowAgain`                                                                                                                                                                                              |
| Exercise time and dates, results sheet                     | `Support/Exercise/Window`, `Settings`, `Attempts`, `Results::csv`, `ExerciseRunner.vue`, `ExerciseEditor.vue`                                                                                                                                                                                                         |
| Note PDF page                                              | `Support/Note/NotePdf::page`, `features/notes/components/NotePdfPage.vue`, `docker/chrome/server.mjs` (`landscape`)                                                                                                                                                                                                   |
| Note PDF header and footer                                 | kept on the note (`notes.pdf_margins`, `NotePdfMarginsController`, saved by `pages/notes/Show.vue` without moving `updated_at`); `NotePdfController` (`header`, `footer`, `numbers`), `NotePdf::bytes` (into the print page's address), `features/notes/lib/pdfMargins.ts`, `resources/css/print.css` (`@page` boxes) |
| Drive trash                                                | `DriveFile` (soft deletes, bytes go on force delete), `DriveTrashController`, `features/drive/components/DriveTrash.vue`, `drive:empty-trash`, MCP `RestoreFile`                                                                                                                                                      |
| Design material and infill                                 | `features/designs/composables/useDesignMaterial.ts`, `components/DesignMaterial.vue`                                                                                                                                                                                                                                  |
| Laser job length and time                                  | `features/cad/export.ts` (`jobMeasures`), `CadBar.vue`                                                                                                                                                                                                                                                                |
| SPICE netlist                                              | `features/boards/circuit/spice.ts`                                                                                                                                                                                                                                                                                    |
| GPX                                                        | `features/maps/lib/gpx.ts`, `explore/PlacesPanel.vue`                                                                                                                                                                                                                                                                 |
| Browser check retries                                      | `Support/Browser/SuiteRun::tried`, `BrowserSuite::retries`, `SuiteSettings.vue`                                                                                                                                                                                                                                       |
| Kinds of board, each with its own tools; sidebar sub menus | `features/boards/kinds.ts`, `lib/appFamilies.ts`, `components/app/SidebarGroups.vue`, `AppEntry.vue`, `Http/Controllers/Board/PresentationController`, `pages/presentations`                                                                                                                                          |
