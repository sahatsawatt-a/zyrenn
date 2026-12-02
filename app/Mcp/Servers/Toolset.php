<?php

namespace App\Mcp\Servers;

use App\Mcp\Tools\Agents\AskAgent;
use App\Mcp\Tools\Agents\DeleteAgent;
use App\Mcp\Tools\Agents\GetAgent;
use App\Mcp\Tools\Agents\ListAgents;
use App\Mcp\Tools\Agents\SaveAgent;
use App\Mcp\Tools\Boards\CircuitAsDiagram;
use App\Mcp\Tools\Boards\CreateBoard;
use App\Mcp\Tools\Boards\CreateCircuit;
use App\Mcp\Tools\Boards\CreateFloorPlan;
use App\Mcp\Tools\Boards\DeleteBoard;
use App\Mcp\Tools\Boards\ExportBoard;
use App\Mcp\Tools\Boards\GetBoard;
use App\Mcp\Tools\Boards\GetCircuitBench;
use App\Mcp\Tools\Boards\GetFloorPlan;
use App\Mcp\Tools\Boards\GetPart;
use App\Mcp\Tools\Boards\ListBoardFolders;
use App\Mcp\Tools\Boards\ListBoards;
use App\Mcp\Tools\Boards\ListBoardVersions;
use App\Mcp\Tools\Boards\ListMyShapes;
use App\Mcp\Tools\Boards\LookAtHouse;
use App\Mcp\Tools\Boards\PlaceMyShape;
use App\Mcp\Tools\Boards\RestoreBoardVersion;
use App\Mcp\Tools\Boards\SaveMyShape;
use App\Mcp\Tools\Boards\UpdateBoard;
use App\Mcp\Tools\Boards\UpdateFloorPlan;
use App\Mcp\Tools\BrowserChecks\CloseBrowserPage;
use App\Mcp\Tools\BrowserChecks\DoBrowserStep;
use App\Mcp\Tools\BrowserChecks\EditBrowserCheck;
use App\Mcp\Tools\BrowserChecks\GetBrowserRun;
use App\Mcp\Tools\BrowserChecks\GetBrowserSuite;
use App\Mcp\Tools\BrowserChecks\ListBrowserSuites;
use App\Mcp\Tools\BrowserChecks\LookAtPage;
use App\Mcp\Tools\BrowserChecks\OpenBrowserPage;
use App\Mcp\Tools\BrowserChecks\RunBrowserSuite;
use App\Mcp\Tools\BrowserChecks\SaveBrowserCheck;
use App\Mcp\Tools\BrowserChecks\SaveBrowserSuite;
use App\Mcp\Tools\BrowserChecks\StopBrowserRun;
use App\Mcp\Tools\Chats\GetChat;
use App\Mcp\Tools\Chats\ListChats;
use App\Mcp\Tools\Chats\SayInChat;
use App\Mcp\Tools\Chats\UpdateChat;
use App\Mcp\Tools\Connections\ListConnections;
use App\Mcp\Tools\Designs\CreateDesign;
use App\Mcp\Tools\Designs\DeleteDesign;
use App\Mcp\Tools\Designs\GetDesign;
use App\Mcp\Tools\Designs\ListDesignFolders;
use App\Mcp\Tools\Designs\ListDesigns;
use App\Mcp\Tools\Designs\UpdateDesign;
use App\Mcp\Tools\Devices\CloseDevice;
use App\Mcp\Tools\Devices\ConnectDevice;
use App\Mcp\Tools\Devices\DoDeviceStep;
use App\Mcp\Tools\Devices\ListDevices;
use App\Mcp\Tools\Devices\LookAtScreen;
use App\Mcp\Tools\Devices\OpenDevice;
use App\Mcp\Tools\Drive\CreateSpreadsheet;
use App\Mcp\Tools\Drive\DeleteFile;
use App\Mcp\Tools\Drive\DownloadLink;
use App\Mcp\Tools\Drive\EditSpreadsheet;
use App\Mcp\Tools\Drive\GetDownload;
use App\Mcp\Tools\Drive\GetFile;
use App\Mcp\Tools\Drive\GetTranscript;
use App\Mcp\Tools\Drive\ListDrive;
use App\Mcp\Tools\Drive\LookAtLink;
use App\Mcp\Tools\Drive\RequestUpload;
use App\Mcp\Tools\Drive\RestoreFile;
use App\Mcp\Tools\Drive\StopDownload;
use App\Mcp\Tools\Drive\TranscribeFile;
use App\Mcp\Tools\Drive\UpdateFile;
use App\Mcp\Tools\Drive\UploadFile;
use App\Mcp\Tools\Exercises\CreateExercise;
use App\Mcp\Tools\Exercises\DeleteExercise;
use App\Mcp\Tools\Exercises\GetExercise;
use App\Mcp\Tools\Exercises\GetExerciseResults;
use App\Mcp\Tools\Exercises\ListExerciseFolders;
use App\Mcp\Tools\Exercises\ListExercises;
use App\Mcp\Tools\Exercises\ShareExercise;
use App\Mcp\Tools\Exercises\UpdateExercise;
use App\Mcp\Tools\Graphics\CreateGraphic;
use App\Mcp\Tools\Graphics\DeleteGraphic;
use App\Mcp\Tools\Graphics\ExportGraphic;
use App\Mcp\Tools\Graphics\GetGraphic;
use App\Mcp\Tools\Graphics\ListGraphics;
use App\Mcp\Tools\Graphics\UpdateGraphic;
use App\Mcp\Tools\Guide\GetGuidePage;
use App\Mcp\Tools\Guide\SearchGuide;
use App\Mcp\Tools\Knowledge\DeleteKnowledge;
use App\Mcp\Tools\Knowledge\ListKnowledge;
use App\Mcp\Tools\Knowledge\SaveKnowledge;
use App\Mcp\Tools\Knowledge\SearchKnowledge;
use App\Mcp\Tools\Media\EditMedia;
use App\Mcp\Tools\Media\GetMedia;
use App\Mcp\Tools\Media\GetMediaEdit;
use App\Mcp\Tools\Notes\CreateNote;
use App\Mcp\Tools\Notes\DeleteNote;
use App\Mcp\Tools\Notes\EditNote;
use App\Mcp\Tools\Notes\EditNotes;
use App\Mcp\Tools\Notes\GetNote;
use App\Mcp\Tools\Notes\ListFolders;
use App\Mcp\Tools\Notes\ListNotes;
use App\Mcp\Tools\Notes\ListNoteVersions;
use App\Mcp\Tools\Notes\SetNoteOrder;
use App\Mcp\Tools\Notes\ShareNote;
use App\Mcp\Tools\Notes\UpdateNote;
use App\Mcp\Tools\Places\DeletePlace;
use App\Mcp\Tools\Places\GetMetroRoute;
use App\Mcp\Tools\Places\ListPlaces;
use App\Mcp\Tools\Places\SavePlace;
use App\Mcp\Tools\Places\SearchPlaces;
use App\Mcp\Tools\Planner\ListPosts;
use App\Mcp\Tools\Planner\SavePost;
use App\Mcp\Tools\Product\GetProduct;
use App\Mcp\Tools\Product\GetProductPart;
use App\Mcp\Tools\Product\ListProductRequests;
use App\Mcp\Tools\Product\ListRequirements;
use App\Mcp\Tools\Product\SaveProductRequest;
use App\Mcp\Tools\Product\SaveRequirement;
use App\Mcp\Tools\Product\UpdateProduct;
use App\Mcp\Tools\Projects\CreateProject;
use App\Mcp\Tools\Projects\InviteToProject;
use App\Mcp\Tools\Projects\ListProjects;
use App\Mcp\Tools\Songs\CreateSong;
use App\Mcp\Tools\Songs\DeleteSong;
use App\Mcp\Tools\Songs\GetSong;
use App\Mcp\Tools\Songs\ListSongFolders;
use App\Mcp\Tools\Songs\ListSongs;
use App\Mcp\Tools\Songs\UpdateSong;
use App\Mcp\Tools\Tables\CreateTable;
use App\Mcp\Tools\Tables\DeleteTable;
use App\Mcp\Tools\Tables\GetTable;
use App\Mcp\Tools\Tables\ListTableFolders;
use App\Mcp\Tools\Tables\ListTables;
use App\Mcp\Tools\Tables\UpdateTable;
use App\Mcp\Tools\Things\CompileThing;
use App\Mcp\Tools\Things\FlashThing;
use App\Mcp\Tools\Things\GetThing;
use App\Mcp\Tools\Things\GetThingHistory;
use App\Mcp\Tools\Things\GetThingSketch;
use App\Mcp\Tools\Things\GetThingTests;
use App\Mcp\Tools\Things\ListThingAlerts;
use App\Mcp\Tools\Things\ListThings;
use App\Mcp\Tools\Things\ListUsbBoards;
use App\Mcp\Tools\Things\MoveThing;
use App\Mcp\Tools\Things\RunThingTest;
use App\Mcp\Tools\Things\SaveThingAlert;
use App\Mcp\Tools\Things\StopThing;
use App\Mcp\Tools\Things\TellThing;
use App\Mcp\Tools\Things\ThingSerial;
use App\Mcp\Tools\Things\UpdateThing;
use App\Mcp\Tools\Things\UpdateThingSketch;
use App\Mcp\Tools\Tickets\CommentOnTicket;
use App\Mcp\Tools\Tickets\CreateTicket;
use App\Mcp\Tools\Tickets\GetTicket;
use App\Mcp\Tools\Tickets\ListTickets;
use App\Mcp\Tools\Tickets\UpdateTicket;
use App\Mcp\Tools\Trips\CreateTrip;
use App\Mcp\Tools\Trips\DeleteTrip;
use App\Mcp\Tools\Trips\GetTrip;
use App\Mcp\Tools\Trips\ListTripFolders;
use App\Mcp\Tools\Trips\ListTrips;
use App\Mcp\Tools\Trips\UpdateTrip;
use App\Mcp\Tools\UserTool;
use App\Mcp\Tools\Workflows\CreateWorkflow;
use App\Mcp\Tools\Workflows\DeleteWorkflow;
use App\Mcp\Tools\Workflows\GetWorkflow;
use App\Mcp\Tools\Workflows\GetWorkflowRun;
use App\Mcp\Tools\Workflows\ListWorkflowFolders;
use App\Mcp\Tools\Workflows\ListWorkflowRuns;
use App\Mcp\Tools\Workflows\ListWorkflows;
use App\Mcp\Tools\Workflows\ListWorkflowSteps;
use App\Mcp\Tools\Workflows\ListWorkflowVersions;
use App\Mcp\Tools\Workflows\PublishWorkflow;
use App\Mcp\Tools\Workflows\RestoreWorkflowVersion;
use App\Mcp\Tools\Workflows\RunWorkflow;
use App\Mcp\Tools\Workflows\RunWorkflowAgain;
use App\Mcp\Tools\Workflows\SwitchWorkflow;
use App\Mcp\Tools\Workflows\UpdateWorkflow;

/**
 * Every tool both MCP servers offer, in the order a client lists them: the
 * personal server's acting as the token's owner, the admin server's as any
 * user given by user_id (`global`). A new tool goes here once.
 */
final class Toolset
{
    /** @var list<class-string<UserTool>> */
    private const TOOLS = [
        ListProjects::class,
        CreateProject::class,
        InviteToProject::class,
        ListTickets::class,
        GetTicket::class,
        CreateTicket::class,
        UpdateTicket::class,
        CommentOnTicket::class,
        ListPosts::class,
        SavePost::class,
        GetProduct::class,
        GetProductPart::class,
        UpdateProduct::class,
        ListProductRequests::class,
        SaveProductRequest::class,
        ListRequirements::class,
        SaveRequirement::class,
        ListChats::class,
        GetChat::class,
        SayInChat::class,
        UpdateChat::class,
        ListNotes::class,
        ListFolders::class,
        GetNote::class,
        CreateNote::class,
        UpdateNote::class,
        EditNote::class,
        EditNotes::class,
        ListNoteVersions::class,
        SetNoteOrder::class,
        DeleteNote::class,
        ListBoards::class,
        ListBoardFolders::class,
        GetBoard::class,
        ExportBoard::class,
        CreateBoard::class,
        UpdateBoard::class,
        ListMyShapes::class,
        PlaceMyShape::class,
        SaveMyShape::class,
        DeleteBoard::class,
        ListBoardVersions::class,
        RestoreBoardVersion::class,
        CreateCircuit::class,
        GetCircuitBench::class,
        CircuitAsDiagram::class,
        GetPart::class,
        CreateFloorPlan::class,
        GetFloorPlan::class,
        LookAtHouse::class,
        UpdateFloorPlan::class,
        ListTables::class,
        ListTableFolders::class,
        GetTable::class,
        CreateTable::class,
        UpdateTable::class,
        DeleteTable::class,
        ListTrips::class,
        ListTripFolders::class,
        GetTrip::class,
        CreateTrip::class,
        UpdateTrip::class,
        DeleteTrip::class,
        ListDesigns::class,
        ListDesignFolders::class,
        GetDesign::class,
        CreateDesign::class,
        UpdateDesign::class,
        DeleteDesign::class,
        ListGraphics::class,
        GetGraphic::class,
        CreateGraphic::class,
        UpdateGraphic::class,
        ExportGraphic::class,
        DeleteGraphic::class,
        ListSongs::class,
        ListSongFolders::class,
        GetSong::class,
        CreateSong::class,
        UpdateSong::class,
        DeleteSong::class,
        ListExercises::class,
        ListExerciseFolders::class,
        GetExercise::class,
        CreateExercise::class,
        UpdateExercise::class,
        GetExerciseResults::class,
        DeleteExercise::class,
        ListBrowserSuites::class,
        GetBrowserSuite::class,
        SaveBrowserSuite::class,
        LookAtPage::class,
        RunBrowserSuite::class,
        GetBrowserRun::class,
        StopBrowserRun::class,
        SaveBrowserCheck::class,
        EditBrowserCheck::class,
        OpenBrowserPage::class,
        DoBrowserStep::class,
        CloseBrowserPage::class,
        ListDevices::class,
        ConnectDevice::class,
        LookAtScreen::class,
        OpenDevice::class,
        DoDeviceStep::class,
        CloseDevice::class,
        SearchGuide::class,
        GetGuidePage::class,
        ListConnections::class,
        ListKnowledge::class,
        SaveKnowledge::class,
        SearchKnowledge::class,
        DeleteKnowledge::class,
        ListAgents::class,
        GetAgent::class,
        SaveAgent::class,
        AskAgent::class,
        DeleteAgent::class,
        ListThings::class,
        GetThing::class,
        UpdateThing::class,
        GetThingSketch::class,
        UpdateThingSketch::class,
        CompileThing::class,
        ListUsbBoards::class,
        FlashThing::class,
        ThingSerial::class,
        RunThingTest::class,
        GetThingTests::class,
        MoveThing::class,
        StopThing::class,
        GetThingHistory::class,
        ListThingAlerts::class,
        SaveThingAlert::class,
        TellThing::class,
        GetTranscript::class,
        TranscribeFile::class,
        ShareNote::class,
        ShareExercise::class,
        ListWorkflows::class,
        GetWorkflow::class,
        ListWorkflowFolders::class,
        ListWorkflowSteps::class,
        CreateWorkflow::class,
        UpdateWorkflow::class,
        PublishWorkflow::class,
        ListWorkflowVersions::class,
        RestoreWorkflowVersion::class,
        DeleteWorkflow::class,
        RunWorkflow::class,
        RunWorkflowAgain::class,
        SwitchWorkflow::class,
        ListWorkflowRuns::class,
        GetWorkflowRun::class,
        SearchPlaces::class,
        GetMetroRoute::class,
        ListPlaces::class,
        SavePlace::class,
        DeletePlace::class,
        ListDrive::class,
        GetFile::class,
        GetMedia::class,
        EditMedia::class,
        GetMediaEdit::class,
        UploadFile::class,
        RequestUpload::class,
        LookAtLink::class,
        DownloadLink::class,
        GetDownload::class,
        StopDownload::class,
        UpdateFile::class,
        EditSpreadsheet::class,
        CreateSpreadsheet::class,
        DeleteFile::class,
        RestoreFile::class,
    ];

    /**
     * @return list<UserTool>
     */
    public static function tools(bool $global): array
    {
        return array_map(fn (string $tool) => new $tool(global: $global), self::TOOLS);
    }
}
