import type { RouteDefinition } from '@/wayfinder';
import {
    BookOpenText,
    Bot,
    Clapperboard,
    Box,
    CircuitBoard,
    ClipboardCheck,
    Cpu,
    Download,
    FlaskConical,
    HardDrive,
    House,
    Inbox,
    Megaphone,
    LayoutPanelTop,
    ListTree,
    Map as MapIcon,
    Music,
    MessagesSquare,
    MonitorCheck,
    MonitorPlay,
    MousePointerClick,
    NotebookPen,
    PencilRuler,
    Plane,
    Presentation,
    RadioTower,
    Sheet,
    Table2,
    Ticket,
    Workflow,
} from '@lucide/vue';
import type { Component } from 'vue';
import { index as agentsIndex } from '@/routes/agents';
import { index as boardsIndex } from '@/routes/boards';
import { index as presentationsIndex } from '@/routes/presentations';
import { index as floorplansIndex } from '@/routes/floorplans';
import { index as projectFloorplansIndex } from '@/routes/projects/floorplans';
import { index as housesIndex } from '@/routes/houses';
import { index as projectHousesIndex } from '@/routes/projects/houses';
import { index as projectPresentationsIndex } from '@/routes/projects/presentations';
import { index as checksIndex } from '@/routes/checks';
import { index as cadIndex } from '@/routes/cad';
import { index as chatsIndex } from '@/routes/chats';
import { index as circuitsIndex } from '@/routes/circuits';
import { index as designsIndex } from '@/routes/designs';
import { index as driveIndex } from '@/routes/drive';
import { index as exercisesIndex } from '@/routes/exercises';
import { index as knowledgeIndex } from '@/routes/knowledge';
import { index as labIndex } from '@/routes/lab';
import { index as downloadsIndex } from '@/routes/downloads';
import { index as mapsIndex } from '@/routes/maps';
import { index as mediaIndex } from '@/routes/media';
import { index as sheetsIndex } from '@/routes/sheets';
import { index as songsIndex } from '@/routes/songs';
import { index as notesIndex } from '@/routes/notes';
import { index as partsIndex } from '@/routes/parts';
import { chat as projectChat, inbox as projectInbox } from '@/routes/projects';
import { index as projectPlanner } from '@/routes/projects/planner';
import { index as projectAgentsIndex } from '@/routes/projects/agents';
import { index as projectBoardsIndex } from '@/routes/projects/boards';
import { index as projectCadIndex } from '@/routes/projects/cad';
import { index as projectChecksIndex } from '@/routes/projects/checks';
import { index as projectCircuitsIndex } from '@/routes/projects/circuits';
import { index as projectDesignsIndex } from '@/routes/projects/designs';
import { index as projectDriveIndex } from '@/routes/projects/drive';
import { index as projectExercisesIndex } from '@/routes/projects/exercises';
import { index as projectKnowledgeIndex } from '@/routes/projects/knowledge';
import { index as projectMapsIndex } from '@/routes/projects/maps';
import { index as projectMediaIndex } from '@/routes/projects/media';
import { index as projectSheetsIndex } from '@/routes/projects/sheets';
import { index as projectSongsIndex } from '@/routes/projects/songs';
import { index as projectNotesIndex } from '@/routes/projects/notes';
import { index as projectProduct } from '@/routes/projects/product';
import { index as projectPrototypes } from '@/routes/projects/prototypes';
import { index as projectTablesIndex } from '@/routes/projects/tables';
import { index as projectTicketsIndex } from '@/routes/projects/tickets';
import { index as projectTripsIndex } from '@/routes/projects/trips';
import { index as projectWorkflowsIndex } from '@/routes/projects/workflows';
import { index as tablesIndex } from '@/routes/tables';
import { index as thingsIndex } from '@/routes/things';
import { index as projectThingsIndex } from '@/routes/projects/things';
import { index as tripsIndex } from '@/routes/trips';
import { index as workflowsIndex } from '@/routes/workflows';
import type { AppKey } from '@/types/apps';

// Every app a space can have, as the screens show it: its name, its
// picture, what it is for, and where it opens -- in one's own space or a
// project's. The server says which a space has, and how they are grouped
// (the shared `sidebar` prop); these say how each looks.

export type App = {
    title: string;
    icon: Component;
    // A line on what it is for: on the type cards and in the Apps settings
    about: string;
    // Only a project has it: nobody asks for these in one's own space
    projectOnly?: boolean;
    // Where it opens: in a project, by its ref_id; in one's own space, none
    href: (project: string | null) => RouteDefinition<'get'> | null;
};

const owned =
    (
        own: () => RouteDefinition<'get'>,
        project: (ref: string) => RouteDefinition<'get'>,
    ) =>
    (ref: string | null) =>
        ref ? project(ref) : own();

const projectOnly =
    (project: (ref: string) => RouteDefinition<'get'>) =>
    (ref: string | null) =>
        ref ? project(ref) : null;

export const APPS: Record<AppKey, App> = {
    chat: {
        title: 'Chat',
        icon: MessagesSquare,
        about: 'Groups to talk in, and AI chats.',
        href: owned(chatsIndex, projectChat),
    },
    inbox: {
        title: 'Inbox',
        icon: Inbox,
        about: 'Customers’ messages from every service, in one place.',
        projectOnly: true,
        href: projectOnly(projectInbox),
    },
    planner: {
        title: 'Planner',
        icon: Megaphone,
        about: 'Posts for social media planned on a calendar, one version for each platform, published by a workflow.',
        projectOnly: true,
        href: projectOnly(projectPlanner),
    },
    notes: {
        title: 'Notes',
        icon: NotebookPen,
        about: 'Pages to write and share.',
        href: owned(notesIndex, projectNotesIndex),
    },
    boards: {
        title: 'Boards',
        icon: Presentation,
        about: 'Whiteboards, diagrams and slides.',
        href: owned(boardsIndex, projectBoardsIndex),
    },
    presentations: {
        title: 'Presentations',
        icon: MonitorPlay,
        about: 'Slides to show, with the tools for slides.',
        href: owned(presentationsIndex, projectPresentationsIndex),
    },
    floorplans: {
        title: 'Floor plans',
        icon: LayoutPanelTop,
        about: 'Houses drawn to scale: walls, doors, windows and rooms.',
        href: owned(floorplansIndex, projectFloorplansIndex),
    },
    houses: {
        title: 'Houses',
        icon: House,
        about: 'Houses in 3D from their floor plans, to look round and walk through.',
        href: owned(housesIndex, projectHousesIndex),
    },
    tables: {
        title: 'Tables',
        icon: Table2,
        about: 'Rows and columns, like a spreadsheet.',
        href: owned(tablesIndex, projectTablesIndex),
    },
    sheets: {
        title: 'Spreadsheets',
        icon: Sheet,
        about: 'Excel, OpenDocument, CSV and Numbers files, seen and edited.',
        href: owned(sheetsIndex, projectSheetsIndex),
    },
    exercises: {
        title: 'Exercises',
        icon: ClipboardCheck,
        about: 'Questions to answer, checked and scored; shown in a note too.',
        href: owned(exercisesIndex, projectExercisesIndex),
    },
    drive: {
        title: 'Drive',
        icon: HardDrive,
        about: 'Files and pictures.',
        href: owned(driveIndex, projectDriveIndex),
    },
    media: {
        title: 'Media editor',
        icon: Clapperboard,
        about: 'Videos and sounds cut, joined, captioned and scored; photos edited.',
        href: owned(mediaIndex, projectMediaIndex),
    },
    music: {
        title: 'Music',
        icon: Music,
        about: 'Songs made and recorded: drums, instruments, takes.',
        href: owned(songsIndex, projectSongsIndex),
    },
    maps: {
        title: 'Maps',
        icon: MapIcon,
        about: 'Places, saved in lists.',
        href: owned(mapsIndex, projectMapsIndex),
    },
    trips: {
        title: 'Trips',
        icon: Plane,
        about: 'Plans day by day: stops, flights, hotels.',
        href: owned(tripsIndex, projectTripsIndex),
    },
    designs: {
        title: 'Designs',
        icon: Box,
        about: '3D parts made from sizes: cases, mounts, brackets, for printing.',
        href: owned(designsIndex, projectDesignsIndex),
    },
    cad: {
        title: 'Laser CAD',
        icon: PencilRuler,
        about: 'Parts drawn to the millimetre, cut, scored or engraved by a laser.',
        href: owned(cadIndex, projectCadIndex),
    },
    circuits: {
        title: 'Circuits',
        icon: CircuitBoard,
        about: 'Breadboards wired and run: parts, jumpers, an Arduino and its sketch.',
        href: owned(circuitsIndex, projectCircuitsIndex),
    },
    things: {
        title: 'Things',
        icon: RadioTower,
        about: 'Real boards on this machine’s MQTT broker: a robot, a sensor, driven like their twin.',
        href: owned(thingsIndex, projectThingsIndex),
    },
    parts: {
        title: 'Parts',
        icon: Cpu,
        about: 'Every electronic part: what it is rated for, how it is drawn, how it looks in 3D.',
        // The app's, not a space's: the same page from anywhere
        href: () => partsIndex(),
    },
    workflows: {
        title: 'Workflows',
        icon: Workflow,
        about: 'Steps that run by themselves.',
        href: owned(workflowsIndex, projectWorkflowsIndex),
    },
    agents: {
        title: 'Agents',
        icon: Bot,
        about: 'AI that answers, with its own instructions.',
        href: owned(agentsIndex, projectAgentsIndex),
    },
    knowledge: {
        title: 'Knowledge',
        icon: BookOpenText,
        about: 'What AI answers from.',
        href: owned(knowledgeIndex, projectKnowledgeIndex),
    },
    product: {
        title: 'Product',
        icon: ListTree,
        about: 'What the product is, what was asked, what it must do.',
        projectOnly: true,
        href: projectOnly(projectProduct),
    },
    tickets: {
        title: 'Tickets',
        icon: Ticket,
        about: 'Bugs to fix and features to add.',
        projectOnly: true,
        href: projectOnly(projectTicketsIndex),
    },
    prototypes: {
        title: 'Prototypes',
        icon: MousePointerClick,
        about: 'Clickable screens to agree on before building.',
        projectOnly: true,
        href: projectOnly(projectPrototypes),
    },
    browser_checks: {
        title: 'Browser checks',
        icon: MonitorCheck,
        about: 'A real browser going through a site.',
        href: owned(checksIndex, projectChecksIndex),
    },
    lab: {
        title: 'Lab',
        icon: FlaskConical,
        about: 'Try the models on this machine: pictures, speech, text.',
        // The same page in any space: it keeps nothing
        href: () => labIndex(),
    },
    downloads: {
        title: 'Downloader',
        icon: Download,
        about: 'A video, or a post’s photos, from a link saved to your Drive.',
        // The same page in any space: what it downloads goes into one's own Drive
        href: () => downloadsIndex(),
    },
};

/** Every app, in the order they are listed when nothing groups them. */
export const APP_KEYS = Object.keys(APPS) as AppKey[];

/** Where an app opens in a space: a project's, by ref_id, or one's own. */
export const appHref = (key: AppKey, project: string | null) =>
    APPS[key]?.href(project) ?? null;
