import type { Tour, TourStep } from './tour';

// The tours there are, each offered on a topic of the Guide. Each finds
// things by what they say, as a person would, so a tour stays right as long
// as the screen does.

const MENU = '[data-sidebar="menu-button"]';
const BOARD = '[data-board-canvas] canvas, .konvajs-content canvas';

// On a phone the menu is folded behind a button: opened first
const openMenu: TourStep = {
    say: 'The menu is folded away behind this button.',
    do: 'click',
    at: '[data-sidebar="trigger"]',
    narrow: true,
};

export const TOURS: Tour[] = [
    {
        id: 'around',
        topic: 'getting-started',
        title: 'Find your way around',
        about: 'What each part of the app is for, one by one.',
        steps: [
            openMenu,
            {
                say: 'Notes: pages you write, with tables, boards and pictures in them.',
                at: MENU,
                text: 'Notes',
            },
            {
                say: 'Boards: whiteboards for shapes, sticky notes and diagrams, and circuits and laser drawings on the same canvas.',
                at: MENU,
                text: 'Boards',
            },
            {
                say: 'Tables: rows and columns, with formulas and views of their own.',
                at: MENU,
                text: 'Tables',
            },
            {
                say: 'Drive: your files and pictures, for any page to use.',
                at: MENU,
                text: 'Drive',
            },
            {
                say: 'Workflows: steps that run by themselves, on a timetable or when a message comes in.',
                at: MENU,
                text: 'Workflows',
            },
            {
                // At the sidebar's foot, in the Help menu with the rest of help
                say: 'And Help, with the Guide in it, for how all of it works whenever you need it.',
                at: '[data-test="sidebar-help"]',
            },
        ],
    },
    {
        id: 'note',
        topic: 'notes',
        title: 'Write a note',
        about: 'Make a note, give it a title, and write in it.',
        makes: 'a note called "A note from the tour", in your Notes',
        steps: [
            openMenu,
            {
                say: 'Notes are kept here.',
                do: 'click',
                at: MENU,
                text: 'Notes',
            },
            {
                say: 'Start a new one.',
                do: 'click',
                at: 'button',
                text: 'New note',
            },
            {
                say: 'Give it a title.',
                do: 'type',
                at: '[aria-label="Note title"]',
                value: 'A note from the tour',
            },
            {
                say: 'Enter takes you down into the page.',
                do: 'press',
                at: '[aria-label="Note title"]',
                key: 'Enter',
            },
            {
                say: 'Write as you would anywhere. Type / for a table, a board, a picture and more.',
                do: 'type',
                at: '.tiptap',
                value: 'Notes keep themselves as you write. Type / for a table, a board, a picture and more.',
            },
            {
                say: 'It is saved for you as you go: there is no Save button.',
                text: 'Saved',
            },
        ],
    },
    {
        id: 'board',
        topic: 'getting-started',
        title: 'Make a board',
        about: 'Start a whiteboard and put a sticky note on it.',
        makes: 'a board called "A board from the tour", in your Boards',
        steps: [
            openMenu,
            {
                say: 'Whiteboards are kept here, under Boards.',
                do: 'click',
                at: MENU,
                text: 'Whiteboards',
            },
            {
                say: 'Start a new one.',
                do: 'click',
                at: 'button',
                text: 'New board',
            },
            {
                say: 'Give it a name.',
                do: 'type',
                at: '[placeholder="Untitled board"]',
                value: 'A board from the tour',
            },
            {
                say: 'What can go on a board is in this bar. This is a sticky note.',
                do: 'click',
                at: '[data-test="tool-sticky"]',
            },
            {
                say: 'Press and drag where it should go.',
                do: 'drag',
                at: '[data-board-canvas] canvas, .konvajs-content canvas',
                from: [0.4, 0.35],
                to: [0.55, 0.55],
            },
            {
                say: 'Double-click anything on the board to write on it. That is a board: there is no Save button here either.',
                at: '[data-board-canvas] canvas, .konvajs-content canvas',
            },
        ],
    },
    {
        id: 'shapes',
        topic: 'boards',
        title: 'Join two shapes',
        about: 'Put a shape and a sticky note on a board, and join them.',
        makes: 'a board called "Shapes from the tour", in your Boards',
        steps: [
            openMenu,
            {
                say: 'Whiteboards are kept here, under Boards.',
                do: 'click',
                at: MENU,
                text: 'Whiteboards',
            },
            {
                say: 'Start a new one.',
                do: 'click',
                at: 'button',
                text: 'New board',
            },
            {
                say: 'Give it a name.',
                do: 'type',
                at: '[placeholder="Untitled board"]',
                value: 'Shapes from the tour',
            },
            {
                say: 'Every shape there is, with a search, is behind Shapes.',
                do: 'click',
                at: '[data-test="tool-shapes"]',
            },
            {
                say: 'A rectangle, for a step.',
                do: 'click',
                at: '[data-test="tool-rect"]',
            },
            {
                say: 'Press and drag where it should go.',
                do: 'drag',
                at: BOARD,
                from: [0.25, 0.35],
                to: [0.4, 0.5],
            },
            {
                say: 'And a sticky note beside it.',
                do: 'click',
                at: '[data-test="tool-sticky"]',
            },
            {
                say: 'Drag it out too.',
                do: 'drag',
                at: BOARD,
                from: [0.6, 0.3],
                to: [0.75, 0.55],
            },
            {
                say: 'The connector joins one thing to another.',
                do: 'click',
                at: '[data-test="tool-arrow"]',
            },
            {
                say: 'Drag from the rectangle to the sticky note. Move either one later, and the line stays joined.',
                do: 'drag',
                at: BOARD,
                from: [0.325, 0.425],
                to: [0.675, 0.425],
            },
            {
                say: 'Present plays the board’s frames one screen at a time, like slides.',
                at: '[data-test="present"]',
            },
            {
                say: 'Export saves it as a PDF, or each frame as a picture.',
                at: '[title="Export as a PDF or a picture"]',
                // Not in a phone's bar
                wide: true,
            },
        ],
    },
    {
        id: 'table',
        topic: 'tables',
        title: 'Start a table',
        about: 'Make a table, and see where its fields, filters and sorting are.',
        makes: 'a table called "A table from the tour", in your Tables',
        steps: [
            openMenu,
            {
                say: 'Tables are kept here.',
                do: 'click',
                at: MENU,
                text: 'Tables',
            },
            {
                say: 'Start a new one.',
                do: 'click',
                at: 'button',
                text: 'New table',
            },
            {
                say: 'Give it a name.',
                do: 'type',
                at: '[placeholder="Untitled table"]',
                value: 'A table from the tour',
            },
            {
                say: 'Add a field here: give it a name, and say what kind of value it holds.',
                at: '[title="Add a field"]',
            },
            {
                say: 'Search looks through every field at once.',
                at: '[placeholder="Search rows"]',
            },
            {
                say: 'Filter shows only the rows that match.',
                at: 'button',
                text: 'Filter',
            },
            {
                say: 'Sort puts them in order, by any field.',
                at: 'button',
                text: 'Sort',
            },
            {
                say: 'And Export downloads the rows on show as a CSV file.',
                at: '[title="Download the rows shown as a CSV file"]',
            },
        ],
    },
    {
        id: 'places',
        topic: 'maps-and-trips',
        title: 'Maps and trips',
        about: 'Where places are found and kept, and where trips are planned.',
        steps: [
            openMenu,
            {
                say: 'Places you keep are in Maps.',
                do: 'click',
                at: MENU,
                text: 'Maps',
            },
            {
                say: 'Search for a place here, or click anywhere on the map.',
                at: '[placeholder="Search places"]',
            },
            {
                say: 'Saved places go in lists of your own, here.',
                text: 'Your places',
            },
            {
                say: 'Click a place on the map for its card: its address, its opening hours, and Directions to it.',
                at: '.maplibregl-canvas',
            },
            openMenu,
            {
                say: 'Trips are planned in Trips.',
                do: 'click',
                at: MENU,
                text: 'Trips',
            },
            {
                say: 'A new trip has days, hotels and flights, and each day its stops in order.',
                at: 'button',
                text: 'New trip',
            },
        ],
    },
    {
        id: 'drive',
        topic: 'drive',
        title: 'The Drive',
        about: 'Where files go in, and how they are found again.',
        steps: [
            openMenu,
            {
                say: 'Your files are in the Drive.',
                do: 'click',
                at: MENU,
                text: 'Drive',
            },
            {
                say: 'Upload files here, or drop them on the page.',
                at: 'button',
                text: 'Upload',
            },
            {
                say: 'Folders keep them in order: drag a file onto one to move it. A picture’s own menu has Edit photo.',
                at: 'button',
                text: 'New folder',
            },
        ],
    },
    {
        id: 'chat',
        topic: 'chat',
        title: 'Find your chats',
        about: 'Your own rooms, messages with people, and project groups.',
        steps: [
            openMenu,
            { say: 'Chat is here.', do: 'click', at: MENU, text: 'Chat' },
            {
                say: 'A chat room is yours, for you and your workflows to write in.',
                at: 'button',
                text: 'New Chat Room',
            },
            {
                say: 'New message writes to anyone you share a project with.',
                at: 'button',
                text: 'New message',
            },
            {
                say: 'One to one conversations are listed here.',
                text: 'Direct messages',
            },
            {
                say: 'And a project’s groups here.',
                at: 'h2, h3, p, span',
                text: 'Groups',
            },
        ],
    },
    {
        id: 'projects',
        topic: 'projects',
        title: 'Switch to a project',
        about: 'Where projects are started and switched between.',
        steps: [
            openMenu,
            {
                say: 'This says whose space you are in: your own, or a project’s.',
                do: 'click',
                at: '[data-test="project-switcher"]',
            },
            {
                say: 'Start a project here, then add people to it from its settings.',
                at: '[data-test="new-project"]',
            },
            {
                say: 'Close the list again.',
                do: 'press',
                key: 'Escape',
                at: 'body',
            },
            // On a phone the menu is still open: a press beside it closes it
            {
                say: 'And the menu folds away again.',
                do: 'click',
                at: '[data-sidebar="trigger"]',
                narrow: true,
            },
        ],
    },
    {
        id: 'workflow',
        topic: 'workflows',
        title: 'Start a workflow',
        about: 'Where workflows are made, and the templates to start from.',
        steps: [
            openMenu,
            {
                say: 'Workflows are kept here.',
                do: 'click',
                at: MENU,
                text: 'Workflows',
            },
            {
                say: 'New workflow starts an empty one, from what sets it off.',
                at: 'button',
                text: 'New workflow',
            },
            {
                say: 'Or start from a template, already joined up.',
                do: 'click',
                at: '[data-from-template]',
            },
            {
                say: 'Each says what it does. Choosing one makes it, ready for your connections.',
                at: '[role="dialog"]',
            },
            { say: 'Close it again.', do: 'press', key: 'Escape', at: 'body' },
        ],
    },
    {
        id: 'settings',
        topic: 'settings',
        title: 'Connect an AI client',
        about: 'Where the token an AI client needs is made.',
        steps: [
            openMenu,
            {
                say: 'Your settings are under your name.',
                do: 'click',
                at: '[data-test="sidebar-menu-button"]',
            },
            {
                say: 'Open Settings.',
                do: 'click',
                at: '[role="menuitem"]',
                text: 'Settings',
            },
            {
                say: 'MCP is for AI clients.',
                do: 'click',
                // By where it goes: the Guide has "MCP" in its own links
                at: 'a[href$="/settings/mcp"]',
            },
            {
                say: 'Name a token after the client it is for, then press Create token and copy it.',
                at: '[placeholder="e.g. Claude Code on laptop"]',
            },
            {
                say: 'Then choose your client, and paste what it shows into it.',
                text: 'Connect a client',
            },
        ],
    },
    {
        id: 'dashboard',
        topic: 'dashboard',
        title: 'What the Dashboard shows',
        about: 'Where to look first when you sign in.',
        steps: [
            openMenu,
            {
                say: 'The Dashboard is your starting point each day.',
                do: 'click',
                at: MENU,
                text: 'Dashboard',
            },
            {
                say: 'Anything waiting on you comes first, and recent work follows it.',
                at: 'h1',
            },
            {
                say: 'This button starts a new note, board or table from here.',
                at: '[data-test="new-menu"]',
            },
        ],
    },
    {
        id: 'music',
        topic: 'music',
        title: 'Start a song and open the Studio',
        about: 'Make a song, then see where mixing and the sound check are.',
        makes: 'a song called "A song from the tour", in your Music',
        steps: [
            openMenu,
            {
                say: 'Songs are kept here.',
                do: 'click',
                at: MENU,
                text: 'Music',
            },
            {
                say: 'Start a new one. It comes with drums and a piano.',
                do: 'click',
                at: 'button',
                text: 'New song',
            },
            {
                say: 'Give it a name.',
                do: 'type',
                at: '[data-test="music-title"]',
                value: 'A song from the tour',
            },
            {
                say: 'Play starts the song, and Stop ends it.',
                at: '[data-test="music-play"]',
            },
            {
                // The view last used comes back, and the Studio has no list of tracks
                say: 'Simple keeps the page plain, to begin with.',
                do: 'click',
                at: '[data-test="music-level-simple"]',
            },
            {
                say: 'Tracks are listed here. Pick one to edit its notes or drum steps.',
                at: '[data-test="music-tracks"]',
            },
            {
                say: 'Studio adds mixing and a sound check.',
                do: 'click',
                at: '[data-test="music-level-studio"]',
            },
            {
                say: 'The Mixer has a fader and a meter for each track.',
                do: 'click',
                at: '[data-test="music-view-mixer"]',
            },
            {
                say: 'Sound check says what is too quiet or too loud.',
                do: 'click',
                at: '[data-test="music-view-check"]',
            },
        ],
    },
    {
        id: 'exercises',
        topic: 'exercises',
        title: 'Start an exercise',
        about: 'Make an exercise, and see where its questions go.',
        makes: 'an exercise, in your Exercises',
        steps: [
            openMenu,
            {
                say: 'Exercises are kept here.',
                do: 'click',
                at: MENU,
                text: 'Exercises',
            },
            {
                say: 'Start a new one.',
                do: 'click',
                at: 'button',
                text: 'New exercise',
            },
            {
                say: 'Its questions are written on the Edit tab.',
                do: 'click',
                at: '[data-test="tab-edit"]',
            },
            {
                say: 'Question adds one, of any kind: choices, a number, words, an order.',
                at: 'button',
                text: 'Question',
            },
            {
                say: 'Do it shows it as the person answering sees it.',
                at: '[data-test="tab-do"]',
            },
            {
                say: 'This button makes a link that anyone can use to do it.',
                at: '[data-test="exercise-share"]',
            },
        ],
    },
    {
        id: 'designs',
        topic: 'designs',
        title: 'Start a design',
        about: 'Make a 3D part, and see where its shapes and sizes are.',
        makes: 'a design called "A part from the tour", in your Designs',
        steps: [
            openMenu,
            {
                say: 'Designs are kept here.',
                do: 'click',
                at: MENU,
                text: 'Designs',
            },
            {
                say: 'Start a new one.',
                do: 'click',
                at: 'button',
                text: 'New design',
            },
            {
                say: 'Give it a name.',
                do: 'type',
                at: '[placeholder="Untitled design"]',
                value: 'A part from the tour',
            },
            {
                say: 'Your parts are listed here. Pick one to change its size.',
                text: 'Parts',
            },
            {
                say: 'The preview updates as soon as a number changes.',
                at: 'canvas',
            },
        ],
    },
    {
        id: 'case',
        topic: 'designs',
        title: 'Make a case for a board',
        about: 'A printable case with a slider for each size, made from a list of boards.',
        makes: 'a design called "Case for ESP32 DevKit V1", in your Designs',
        steps: [
            openMenu,
            {
                say: 'The case maker is on the list of designs.',
                do: 'click',
                at: MENU,
                text: 'Designs',
            },
            {
                say: 'Press A case for a board.',
                do: 'click',
                at: 'button',
                text: 'A case for a board',
            },
            {
                say: 'Pick your board here, or give its size yourself.',
                at: '[data-test="enclosure-board"]',
            },
            {
                say: 'Tick the ports that need a hole.',
                at: '[data-test="enclosure-port-usb"]',
            },
            {
                say: 'Below are sliders for the wall and the room round the board. You can change them later too.',
                at: '[data-test="enclosure-vents"]',
            },
            {
                say: 'Make it.',
                do: 'click',
                at: '[data-test="enclosure-make"]',
            },
            {
                say: 'It opens as a design: the case, its lid and its holes, each a part in this list.',
                text: 'Parts',
            },
            {
                say: 'Every size is a slider under here. Move one and all the parts that use it follow.',
                text: 'Sizes',
            },
            {
                say: 'Export sends it to your slicer when it looks right.',
                at: 'button',
                text: 'Export',
            },
        ],
    },
    {
        id: 'laser-cad',
        topic: 'laser-cad',
        title: 'Start a drawing',
        about: 'Make a drawing to cut, and see where the box maker and the export are.',
        makes: 'a drawing called "A drawing from the tour", in your Laser CAD',
        steps: [
            openMenu,
            {
                say: 'Laser drawings are kept here.',
                do: 'click',
                at: MENU,
                text: 'Laser CAD',
            },
            {
                say: 'Start a new one.',
                do: 'click',
                at: '[data-test="cad-new"]',
            },
            {
                say: 'Give it a name.',
                do: 'type',
                at: '[data-test="cad-new-dialog"] input',
                value: 'A drawing from the tour',
            },
            {
                say: 'Pick the size of your cutter here. The material is just below, and you can change both later.',
                at: '[data-test="cad-new-sheet"]',
            },
            {
                say: 'Now open the sheet.',
                do: 'click',
                at: '[data-test="cad-new-make"]',
            },
            {
                say: 'Box makes a box with finger joints, laid out on the sheet for you.',
                at: 'button',
                text: 'Box',
            },
            {
                say: 'When it is drawn, For the laser saves the file for your cutter, in millimetres.',
                at: 'button',
                text: 'For the laser',
            },
        ],
    },
    {
        id: 'circuits',
        topic: 'circuits',
        title: 'Start a circuit',
        about: 'Make a breadboard with an Arduino, and see where it is run.',
        makes: 'a circuit called "A circuit from the tour", in your Circuits',
        steps: [
            openMenu,
            {
                say: 'Circuits are kept here.',
                do: 'click',
                at: MENU,
                text: 'Circuits',
            },
            {
                say: 'Start a new one.',
                do: 'click',
                at: '[data-test="circuit-new"]',
            },
            {
                say: 'Give it a name.',
                do: 'type',
                at: '[data-test="circuit-new-dialog"] input',
                value: 'A circuit from the tour',
            },
            {
                say: 'This one starts with an Arduino Uno beside a half breadboard.',
                do: 'click',
                at: '[data-test="circuit-new-dialog"] button',
                text: 'Breadboard and Uno',
            },
            {
                say: 'Now open it.',
                do: 'click',
                at: '[data-test="circuit-new-make"]',
            },
            {
                say: 'Parts sit on the bench. The list of them is on the left.',
                text: 'Bench',
                // Layers are folded away on a phone
                wide: true,
            },
            {
                say: 'This panel is where the circuit is run.',
                do: 'click',
                at: '[data-test="breadboard-panel-toggle"]',
                // Folded away on a phone
                narrow: true,
            },
            {
                say: 'Run starts the circuit, so LEDs light and readings change.',
                at: '[data-test="breadboard-run"]',
            },
            {
                say: 'Build gives you the wiring step by step, for a real bench.',
                at: '[data-test="breadboard-build"]',
            },
        ],
    },
    {
        id: 'parts',
        topic: 'parts',
        title: 'Look through the parts',
        about: 'See what the app knows about each electronic part.',
        steps: [
            openMenu,
            {
                say: 'Parts are in the Help menu, to look up whenever you need one.',
                do: 'click',
                at: '[data-test="sidebar-help"]',
            },
            {
                say: 'Every part the app knows is here.',
                do: 'click',
                at: '[role="menuitem"]',
                text: 'Parts',
            },
            {
                say: 'Pick any part to see how it looks and what it is rated for.',
                at: 'h1, h2',
            },
        ],
    },
    {
        id: 'media-editor',
        topic: 'media-editor',
        title: 'Find the Media editor',
        about: 'See where your videos, sounds and photos are listed.',
        steps: [
            openMenu,
            {
                say: 'Videos, sounds and photos are edited from here.',
                do: 'click',
                at: MENU,
                text: 'Media editor',
            },
            {
                say: 'Search your files by name.',
                at: '[data-test="media-search"]',
            },
        ],
    },
    {
        id: 'ai-agents',
        topic: 'ai-agents',
        title: 'Find your agents',
        about: 'See where agents are made and changed.',
        steps: [
            openMenu,
            {
                say: 'Agents are kept here.',
                do: 'click',
                at: MENU,
                text: 'Agents',
            },
            {
                say: 'New agent starts one. It needs an AI connection first.',
                at: '[data-test="agent-new"]',
            },
        ],
    },
    {
        id: 'knowledge',
        topic: 'knowledge',
        title: 'Find your knowledge',
        about: 'See where the things AI answers from are kept.',
        steps: [
            openMenu,
            {
                say: 'What AI answers from is kept here.',
                do: 'click',
                at: MENU,
                text: 'Knowledge',
            },
            {
                say: 'New knowledge base starts one, from your notes, tables and files.',
                at: '[data-test="knowledge-new"]',
            },
        ],
    },
    {
        id: 'browser-checks',
        topic: 'browser-checks',
        title: 'Start a suite of checks',
        about: 'See where checks of a site are made and run.',
        steps: [
            openMenu,
            {
                say: 'Checks of a site are kept here.',
                do: 'click',
                at: MENU,
                text: 'Browser checks',
            },
            {
                say: 'A suite holds the checks for one site. New suite starts one.',
                at: 'button',
                text: 'New suite',
            },
        ],
    },
    {
        id: 'lab',
        topic: 'lab',
        title: 'Look around the Lab',
        about: 'See what each tab of the Lab tries out.',
        steps: [
            openMenu,
            {
                say: 'The Lab tries out models, and keeps nothing you give it.',
                do: 'click',
                at: MENU,
                text: 'Lab',
            },
            {
                say: 'Pictures shows where a model looks.',
                at: '[data-test="lab-tab-pictures"]',
            },
            {
                say: 'Each tab tries out something different, such as speech or text.',
                do: 'click',
                at: '[data-test="lab-tab-speech"]',
            },
        ],
    },
    {
        id: 'prototypes',
        topic: 'prototypes',
        title: 'Find your prototypes',
        about: 'Where screens to click through are made, in a project.',
        inProject: true,
        steps: [
            openMenu,
            {
                say: 'This lives in a project, so go into one here.',
                do: 'click',
                at: '[data-test="project-switcher"]',
            },
            {
                say: 'Pick a project.',
                do: 'click',
                at: '[data-test="project-switcher-item"]',
            },
            openMenu,
            {
                say: 'Prototypes are kept here.',
                do: 'click',
                at: MENU,
                text: 'Prototypes',
            },
            {
                say: 'New prototype starts one. Its screens are frames at the size of a phone, tablet or desktop.',
                at: '[data-test="new-prototype"]',
            },
        ],
    },
    {
        id: 'inbox',
        topic: 'inbox',
        title: 'Find your customers’ chats',
        about: 'Where customers’ messages come in, in a project.',
        inProject: true,
        steps: [
            openMenu,
            {
                say: 'This lives in a project, so go into one here.',
                do: 'click',
                at: '[data-test="project-switcher"]',
            },
            {
                say: 'Pick a project.',
                do: 'click',
                at: '[data-test="project-switcher-item"]',
            },
            openMenu,
            {
                say: 'Chats with customers come in here.',
                do: 'click',
                at: MENU,
                text: 'Inbox',
            },
            {
                say: 'Once they come, they are sorted into Open, Waiting and Closed.',
                at: 'h1',
                text: 'Inbox',
            },
        ],
    },
    {
        id: 'product',
        topic: 'product',
        title: 'Open the Product page',
        about: 'Where a project’s parts, requests and requirements are kept.',
        inProject: true,
        steps: [
            openMenu,
            {
                say: 'This lives in a project, so go into one here.',
                do: 'click',
                at: '[data-test="project-switcher"]',
            },
            {
                say: 'Pick a project.',
                do: 'click',
                at: '[data-test="project-switcher-item"]',
            },
            openMenu,
            {
                say: 'The Product page is here.',
                do: 'click',
                at: MENU,
                text: 'Product',
            },
            {
                say: 'The Tree lists what the product is made of, and what each part lets someone do.',
                text: 'Tree',
            },
            {
                say: 'Requests keeps what people asked for, word for word.',
                text: 'Requests',
            },
            {
                say: 'Coverage shows what has no requirement or no check yet.',
                text: 'Coverage',
            },
        ],
    },
];

/** The tours offered on one topic of the Guide. */
export const toursFor = (topic: string) =>
    TOURS.filter((tour) => tour.topic === topic);
