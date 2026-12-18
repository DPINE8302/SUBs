import {nycInterchanges,nycInterchangeServedIds,NYC_PLATFORM,samePlatformPoint} from './nyc-interchanges';
import {indexTrackStops,walkTrackChainage} from './rail-stop-index';
import {loadNycBrooklynService,type BrooklynPack} from './nyc-brooklyn-services';
import {NYC_Q_HEADER,buildQProposal} from './nyc-q-corridor';
import {prepareTrackAlignment,reviewTrackBlueprint,editTrackDraft,type TrackAlignment} from './track-blueprint';
import {loadNycBuildings,NYC_BUILDING_COVERAGE} from './nyc-building-geometry';
import {stationQueueHeadline,stationLive,serviceLive,renderCohortInspector,type CohortInspector,type InspectorTelemetry} from './atlas-inspector-views';
import './atlas-inspector-views.css';
import {installAtlasConsole,attachLineWorkspaces} from './atlas-console';
import {ACTIVE_CITY,CITY} from './city-profile';
import {NYC_CORRIDOR_COST,NYC_OPENING_HOUR,NYC_SIX_COST,nycCorridorLayout,nycSixLayout} from './nyc-corridor';
import nycWater from './assets/cities/NYC/water.json' with {type:'json'};
import {createWaterSurvey,type WaterSurvey} from './water-survey';
import bkkWater from './assets/cities/BKK/water.json' with {type:'json'};
import type {DriveRoute} from './drive-routing';
import {ARL_START,ARL_DRAIN_END,emptyArlScore,type ArlScore} from './arl-cohort';
import {arlCorridorLayout,ARL_BASE_BUDGET} from './arl-corridor';
import { SANDBOX_SERVICE_PAYMENT, emptyLineAccount, type LineAccount } from './line-accounts';
import { FARE_PLANS, fareCents, emptyFareComparison, type FareCents } from './fare-policy';
import type { WalkJourney } from './walk-routing';
import { BMA_POPULATION_SOURCE, POPULATION_YEAR, type DistrictPopulation } from './bangkok-population';
import { PLAYBACK_SPEEDS, gameMinutesPerRealSecond, type PlaybackSpeed } from './simulation-clock';
import { CITY_CONTRACTS, normalizeFunding, fundingEarned } from './city-funding';
import type {ModeCounts} from './sandbox-demand';
import {CORRIDOR,emptyRush,finishedRun,rushFinalPlatformWaiting,rushResultArrived,rushDifference,rushReport,rushEmptyReserveGap,rushShareText,rushCapitalAfterBuild,rushOpeningProgress,rushObservedOperations,rushNetworkKey,rushChallengeLine,rushComparison,RUSH_BUDGET,RUSH_COHORT,RUSH_END,RUSH_RIDERS,RUSH_SHARE,TRAIN_PURCHASE,type RushScore,type RushRun,type RushPlan,type RushOperations} from './rush-hour';
import './rush-briefing.css';
import {adviseRush,rushStarterLayout,previewRushSetup,rushStudyMatched} from './rush-advisor';
import {matchedRushCoverage} from './rush-coverage';
import {rushFrequencyMessage,rushFrequencyRecovery} from './rush-recovery';
import {preparedRushReplayNote,type PreparedRushReplay} from './rush-replay-note';


import maplibregl from 'maplibre-gl';
import { SchematicMap } from './schematic-map';
import {captureMapView,currentFittedTerminals,rememberFittedService,sameHandoffCamera,type FittedServiceHandoff,type MapView} from './map-handoff';
import {activeStationService,stationServiceContext,type StationServiceContext} from './station-service-context';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BANGKOK_MODE_LINK } from './launch-selection';
import { captureGameReset, createDraftWriteGuard, isPersistableExpressParentId, resetGameProgress, ResetConfirmationChanged, RUSH_BASELINE_KEY, RUSH_DRAFT_KEY, DRAFT_KEY, MAX_IMPORT_BYTES, readSecondEdition, SECOND_EDITION_KEY, MIGRATION_KEY, loadDraft, normalizeLayout, normalizeProgress, INITIAL_PROGRESS, type Layout, type Progress } from './scenario-storage';

import {CAREER_RULES} from './career-finance';
import {STATION_BUILD_COST,type CareerStopReceipt,type CareerTrackReceipt} from './career-stop-command';
import {CAREER_MODE} from './scenario-storage';
import {TOGGLE_LAYERS,DISMISS_LAYERS,pickLayerFocus,visibleLayerControl} from './layers-focus';
import { serviceObjective, connectedTrackCount, firstDispatchStep } from './first-service';
import type { DispatchAction, StarterResult } from './first-service';
import {terminalSummary,departureTiming} from './dispatch-summary';
import {createServiceScheduleFeedback} from './service-schedule-feedback';
import {sandboxCrewReadout} from './sandbox-crew-readout';
import type {DispatchReliability} from './dispatch-summary';
import {manualSaveKey,manualSaveMessage} from './save-shortcut';
import type {SaveOutcome} from './save-shortcut';
import {trackGuidance} from './track-guidance';
import {serviceFitGeometry,serviceFitInsets} from './service-fit';
import {elapsedEstimate,journeyEstimateOverCutoff,planReply,timingExplanation} from './journey-freshness';
import './journey-refresh.css';
import type {TimingSource} from './journey-freshness';
import {BlueprintMemory} from './blueprint-memory';
import './blueprint-memory.css';
import {STARTER_LOCAL_TRAINS} from './operating-lab';
import { surveyCaption, QUOTE_FORMATTER } from './construction-quote';
import { surveyClient } from './construction-survey-client';
import { BLUE_CORRIDOR_COST, blueCorridorLayout } from './blue-corridor';
import { connectedStopCount, servedStops } from './shared-service';
import { departureInterval, INTERVAL_OPTIONS, estimatedHeadway, fleetSize, MAX_FLEET, SERVICE_SPEED, TRAIN_CREW_PER_HOUR } from './service-fleet';

// Optional practice targets on the Bangkok map, not a recreation of an existing line.
const PRACTICE_SITES = [
    { name: 'West practice stop', label: 'A', center: [100.5304, 13.7443] as [number,number] },
    { name: 'East practice stop', label: 'B', center: [100.5409, 13.7502] as [number,number] },
];
let practiceMarkers: Array<{button:HTMLButtonElement;remove:()=>void}> = [];
let demoButton: HTMLButtonElement;
let sixButton: HTMLButtonElement;
let expressDemoButton:HTMLButtonElement;
let blueCorridorCard:HTMLElement;
let blueCorridorButton:HTMLButtonElement;
let blueCorridorError:HTMLElement;
let mapModeButton: HTMLButtonElement;
let closeMapLayers:(restore?:boolean)=>void=()=>{};
let missionMarkup: HTMLDivElement;
let dispatchGuide:ReturnType<typeof installAtlasConsole>;
let practiceButton: HTMLButtonElement;
let completedSessionTrips = 0;
let missionSignature = '';

// --- CONSTANTS ---
import {createStationFinder} from './station-finder';
import {attachNetworkPrint} from './network-art-ui';
import {TRACK_ELEVATION_BANDS,TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR} from './track-elevation';
import {TRACK_SPEED_BANDS,DRAFT_EDIT_SPEED_DOT,DRAFT_SPEED_DOT_OUTLINE,trackSpeedColor,formatDraftSpeed} from './track-speed-style';
import './station-finder.css';

const SNAP_THRESHOLD = 15; // pixels
const ROUTE_COLORS = ['#007B6B', '#C44E25', '#2F66AF', '#82619F', '#747F2C', '#9F4268'];
const WALK_SPEED_MPS = 1.4; // Average walking speed


// --- TYPE DEFINITIONS ---
type Mode = 'none' | 'draw-track' | 'place-station' | 'delete' | 'set-origin' | 'set-destination';
type LeftPanelMode = 'construction' | 'journey-planner' | 'route-details' | 'demand-details' | 'station-details';
type TrackCount = 'single' | 'parallel' | 'quad';
type BuildMethod = 'cut-and-cover' | 'tbm' | 'viaduct';
// FIX: Added `coords` to JourneyLeg to match the data structure sent from the worker and used for animation.
type JourneyLeg = { lineId: string | number; fromStationId: string | number; toStationId: string | number; rideTime: number; transferTime:number; scheduledBoarding?: number; forecastBoarding?:number; coords: number[][] };
type JourneyRoute = { legs: JourneyLeg[]; totalTime: number; waitTime: number; rideTime: number; transferTime:number; homeWait?:number; timetableCandidates?:number; };

type Feature<T> = { type: 'Feature'; geometry: T; properties: any; id?: number | string };
type LineString = { type: 'LineString'; coordinates: number[][] };
type Point = { type: 'Point'; coordinates: number[] };
type FeatureCollection<T> = { type: 'FeatureCollection'; features: Feature<T>[] };

// --- STATE ---
let map: any;
let simulationWorker: Worker;
let mode: Mode = 'none';
let leftPanelMode: LeftPanelMode = 'construction';
let nextLineId = 1;
let nextStationId = 1;
let isPlaying = false;
let arlHudPauseHandoff=false;

// Construction State
let trackCount: TrackCount = 'single';
let elevation = 0; // meters
let buildMethod: BuildMethod = 'cut-and-cover';

// Data State
let lines: FeatureCollection<LineString> = { type: 'FeatureCollection', features: [] };
let stations: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
const trains: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
let pendingExpressMarkerReset:{worker:Worker;revision:number}|undefined;
let stationRidership: { [key: string]: number } = {};
let lineRidership:Record<string,number>|null={};
let pendingImportedLineRidership:number|undefined;
type ServiceStats={active:number;retiring:number;headway?:number|null;platformWait?:number|null;missed?:number;signalHeld?:number;signalSeconds?:number;runningLimited?:number;
    dispatchReliability?:DispatchReliability;
    recent?:Array<{at:number;stationId:number|string;direction:number;boarded:number;scheduledAt?:number;scheduleDelaySeconds?:number}>};
let serviceCounts:Record<string,ServiceStats>={};
const serviceScheduleFeedback=createServiceScheduleFeedback();
// Crew rates continue to use a layout already seen in a real simulation tick.
let confirmedServiceRevision=-1;
let routePanelSignature = '';
let servicePanelRender=0;
let pendingServiceStopFit:object|null=null;
let renderedServiceId:number|string|null=null;
let mapQueueSignature = '';
let fleetChangeMessage = '';

// UI Interaction State
let drawingLinePoints: number[][] = [];
let draftUndo:number[][][]=[],draftRedo:number[][][]=[],moveDraftHandle=-1;
const blueprintMemory=new BlueprintMemory();
let blueprintCard:HTMLElement|undefined;
let hoveredStationId: number | string | null = null;
type StationQueueCounts = Record<string,number>;
type StationQueueObservation = {revision:number;counts:StationQueueCounts};
let stationQueueObservation:StationQueueObservation|null=null;
let selectedLineId: number | string | null = null;
let mapRidership=false;
let selectedDemandPointCoords: number[] | null = null;
let pendingDemandTap:object|null=null;
type BangkokDemandOwner={request:number;revision:number;worker:Worker;scene:typeof map;source:unknown;
    panel:HTMLDivElement;point:number[]};
let bangkokDemandSequence=0,pendingBangkokDemand:BangkokDemandOwner|null=null;


// Journey Planner State
let journeyOrigin: Point | null = null;
let journeyDestination: Point | null = null;
let journeyResult: {walkToStationTime?:number;walkFromStationTime?:number;walkAccess?:WalkJourney[];route?:JourneyRoute;reason?:string;
    plannedAt?:number;timingSource?:TimingSource;request?:number;dispatchRevision?:number} | null = null;
let tripNeedsRefresh=false,tripChecking=false,tripAutoRetry=true,dispatchRevision=0;
let tripRefreshFocus:{node:HTMLElement;fromExample?:true}|null=null;
const RUSH_MODE=new URLSearchParams(location.search).get('challenge')==='rush';
const ARL_MODE=new URLSearchParams(location.search).get('challenge')==='arl2018';
const NYC_MODE=ACTIVE_CITY==='new-york';
let nycDemandState:'loading'|'ready'|'unavailable'='loading';
let nycFirstServiceAccess:{revision:number;maxStops:0|1}|undefined;
let nycFirstServiceJobs:number|undefined;
let nycConnectedChoices=false;
let arlState:ArlScore=emptyArlScore();
type ArlTimetableWindow=Pick<ServiceStats,'headway'|'platformWait'|'recent'|'dispatchReliability'>;
let endedArlTimetable:{worker:Worker;revision:number;route:Feature<LineString>;window:ArlTimetableWindow}|null=null;
let arlCard:HTMLElement|undefined;
let rushState:RushScore=emptyRush();
let rushBaseline:RushRun|null=null;
let rushBaselineObserved:string|null|undefined;
let rushBaselineInThisTabOnly=false;
let rushResetErased=false;
let rushCompared=false;
let rushCapitalBudget=RUSH_BUDGET;
let rushStarted=false;
let rushPlan:(RushPlan&{lineId:number|string})|undefined;
let rushOperations:RushOperations|undefined;
let rushClosingBudget:number|null=null;
let rushFinalWaiting:{rail:number;arrived:number;count:number}|null=null;
let rushFirstStudy:ReturnType<typeof previewRushSetup>=null;
let rushPreparedReplay:PreparedRushReplay|undefined;
let rushCard:HTMLElement|undefined;
let suppressSave=false;
let ordinaryResetComplete=false;
let careerStopRequest=0;
let pendingCareerStop:{owner:Worker;request:number;baseRevision:number;station:Feature<Point>}|undefined;
const CAREER_STOP_PENDING='Checking construction funds for this station…';
const CAREER_TRACK_PENDING='Checking funds for the submitted track…';
type CareerTrackDraft={points:number[][];undo:number[][][];redo:number[][][];move:number;
    method:BuildMethod;height:number;tracks:TrackCount};
type PendingCareerTrack={owner:Worker;request:number;baseRevision:number;line:Feature<LineString>;costCents:number;
    draft:CareerTrackDraft;parked?:object;paint:{scene:typeof map;generation:number;source:unknown};
    focus?:HTMLButtonElement;timer?:number};
let careerTrackRequest=0,pendingCareerTrack:PendingCareerTrack|undefined;
const careerFinishSpace=new WeakMap<HTMLButtonElement,'fresh'|'blocked'>();
let journeyRequest=0;
let transfersDelivered=0;
let fareReceipts=0;
let servicePayments=0;
let estimateFare=emptyFareComparison();
let fareFleetRequest=0;
type FareResetReceipt={revision:number;id:number|string;request:number}&({kind:'fleet';count:number}|{kind:'interval';interval:number});
let pendingFareReset:FareResetReceipt|undefined;
type RetainedStationObservation={revision:number;stationId:number;addition?:true};
let pendingRetainedFare:RetainedStationObservation|undefined;
let pendingRetainedCatchment:RetainedStationObservation|undefined;
let mappedBuildings:unknown;
let nextBangkokDemandRetry=0,bangkokDemandRetry:number|undefined;
type CatchmentObservation={stops:number;attempts:number;rail:number;source:string};
let catchmentDemand:CatchmentObservation&{readyCoverage?:{revision:number;mappedStops:0|1}}=
    {stops:0,attempts:0,rail:0,source:"loading"};
let operatingSpend=0;
let stationOverhead=0;
let lineAccounts:Record<string,LineAccount>={};
let sandboxModes:ModeCounts={rail:0,car:0,walk:0};
const demoCoordinates=[[100.5018,13.7445],[100.5292,13.7324],[100.5445,13.7258]];

// --- DOM ELEMENTS ---
let modeHint: HTMLParagraphElement;
let finishLineBtn: HTMLButtonElement;
type UnsavedCareerTracks={worker:Worker;writer:typeof draftWriteGuard;lines:Set<Feature<LineString>>};
type ArlReplaySavePlan={worker:Worker;writer:typeof draftWriteGuard;revision:number;route:Feature<LineString>;fleet:number;interval:number};
type ArlReplaySaveFailure=ArlReplaySavePlan&{outcome:'updated-elsewhere'|'unavailable'};
let draftStatus: HTMLParagraphElement & {
    reflectTrackFinishSave?:(result:'saved'|'updated-elsewhere'|'too-large')=>void;
    unsavedCareerTracks?:UnsavedCareerTracks;
    arlReplaySaveFailure?:ArlReplaySaveFailure;
};
let careerTrackModeNote:HTMLParagraphElement|undefined;
let renderCityCareerTrackNote:((text:string)=>void)|undefined;
let lastSavedTimestamp = 0;
let draftWriteGuard:ReturnType<typeof createDraftWriteGuard>|undefined;
let lastProgressSave = 0;
let savedMinute = -1;
let simulationRevision = 0;
let simulationProgress: Progress = CAREER_MODE?{simTime:CAREER_RULES.openingTime,budget:CAREER_RULES.openingDollars}:NYC_MODE?{...INITIAL_PROGRESS,simTime:NYC_OPENING_HOUR}:{...INITIAL_PROGRESS};
let preferredBasemapLoaded = false;
const OPENFREEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const uiContainer = document.getElementById('ui-container');
let leftPanelContainer: HTMLDivElement;
let stationDetailsPanel:HTMLDivElement;
let mapActions:HTMLElement;
let mapHint:HTMLElement & {keepTrackFinishSave?:()=>boolean;firstTrackCheckout?:{
    count:typeof guidedTrackStopCount;render:typeof renderTrackOnlyOffer;
}};
let mapPrice:HTMLElement;
let quickFinish:HTMLButtonElement;
let quickUndo:HTMLButtonElement;
let selectedStationId:number|string|null=null;
let stationService:StationServiceContext<Feature<Point>>|null=null;
let panelOpen=false;
let stationSignature='';
let finder:ReturnType<typeof createStationFinder>;
let buildTrackBtn: HTMLButtonElement, buildStationBtn: HTMLButtonElement, deleteBtn: HTMLButtonElement;
let undoPointBtn: HTMLButtonElement;
let drawingControls: HTMLDivElement;
let tracksToggle: HTMLInputElement, stationsToggle: HTMLInputElement, trainsToggle: HTMLInputElement, depthToggle: HTMLInputElement, demandToggle: HTMLInputElement, buildingsToggle:HTMLInputElement, speedToggle:HTMLInputElement;
let trackLegend:HTMLElement;
let costDisplay: HTMLSpanElement;
let playBtn: HTMLButtonElement, pauseBtn: HTMLButtonElement;
let apiConfigModal: HTMLDivElement, aboutModal: HTMLDivElement;
let trainsCountDisplay: HTMLSpanElement;
let timeDisplay: HTMLSpanElement;
let playbackPace:PlaybackSpeed=1;
let ridershipDisplay: HTMLSpanElement, budgetDisplay: HTMLSpanElement, cashflowDisplay: HTMLSpanElement, waitTimeDisplay: HTMLSpanElement;
let constructionPanel: HTMLDivElement, journeyPlannerPanel: HTMLDivElement, routeDetailsPanel: HTMLDivElement, demandDetailsPanel: HTMLDivElement;
let constructionBtn: HTMLButtonElement, plannerBtn: HTMLButtonElement, analyticsBtn: HTMLButtonElement;


// --- HELPERS ---
function formatCurrency(value: number) {
    if (Math.abs(value) >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
    if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
    if (Math.abs(value) >= 1_000) return `$${(value / 1_000).toFixed(0)}k`;
    return `$${Math.round(value)}`;
}

function formatCashflow(value: number, isRate: boolean) {
    const sign = value >= 0 ? '+' : '-';
    return `${sign}${formatCurrency(Math.abs(value))}${isRate?'/hr':''}`;
}

function formatLedger(value:number,signed=false) {
    const sign=value<0?'−':signed&&value>0?'+':'';
    return sign+'$'+Math.abs(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}

function formatBudget(value:number) {
    if(CAREER_MODE){
        const cents=Math.round(value*100);
        if(cents!==0&&Math.abs(cents)<100)return formatLedger(cents/100);
    }
    return formatCurrency(value);
}

function formatNumber(value: number) {
    return new Intl.NumberFormat('en-US').format(value);
}

function formatTime(seconds: number): string {
    if (seconds < 60) return `${Math.round(seconds)}s`;
    const minutes = Math.floor(seconds / 60);
    return `${minutes}m`;
}

function turfDistance(from: number[], to: number[]): number {
    const R = 6371; // Radius of the Earth in km
    const dLat = (to[1] - from[1]) * Math.PI / 180;
    const dLon = (to[0] - from[0]) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(from[1] * Math.PI / 180) * Math.cos(to[1] * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c * 1000; // distance in meters
}

function updateDataSource(sourceId: string, data: any) {
    if (!map || !map.getSource(sourceId)) return;
    map.getSource(sourceId).setData(data);
}

function takeExpressMarkerReset(worker:Worker,revision:unknown,kind:'service'|'tick',snapshot?:unknown){
    const pending=pendingExpressMarkerReset;
    if(!pending)return false;
    if(pending.worker!==simulationWorker||pending.revision!==simulationRevision){
        pendingExpressMarkerReset=undefined;
        return false;
    }
    if(pending.worker!==worker||pending.revision!==revision)return false;
    if(kind==='service'){
        if(Object.prototype.toString.call(snapshot)!=='[object Object]')return false;
        const services=snapshot as Record<string,unknown>;
        if(Object.keys(services).length!==lines.features.length||
            lines.features.some(line=>!Object.hasOwn(services,line.properties.id)))return false;
    }
    pendingExpressMarkerReset=undefined;
    return true;
}

function clearTrainsFromCurrentServiceSnapshot(payload:unknown,expressRebuilt=false){
    if(!trains.features.length)return;
    if(!expressRebuilt){
        if(isPlaying||Object.prototype.toString.call(payload)!=='[object Object]')return;
        const snapshot=payload as Record<string,unknown>;
        if(Object.keys(snapshot).length!==lines.features.length)return;
        // The worker reports every line and counts withdrawing, staged, and held trains in active.
        for(const line of lines.features){
            const id=String(line.properties.id);
            if(!Object.hasOwn(snapshot,id))return;
            const value=snapshot[id];
            if(Object.prototype.toString.call(value)!=='[object Object]')return;
            const row=value as Partial<ServiceStats>;
            if(!Object.hasOwn(row,'active')||!Object.hasOwn(row,'retiring')||row.active!==0||row.retiring!==0)return;
        }
    }
    trains.features=[];
    updateDataSource('trains',trains);
}


// --- LOGIC ---
const constructionSurvey=surveyClient(()=>{if(mode==='draw-track'&&costDisplay)updateCostDisplay();});
let surveyWorker:Worker|undefined;
function initConstructionSurvey(footprints:unknown[],bbox:number[],coverageBoxes?:number[][]){
    try{
        surveyWorker?.terminate();
        surveyWorker=new Worker(new URL('./construction-survey.worker.ts',import.meta.url),{type:'module'});
        const w=surveyWorker;constructionSurvey.bind(m=>w.postMessage(m));
        w.onmessage=e=>{
            if(e.data.type==='ready')constructionSurvey.ready();
            else if(e.data.type==='result')constructionSurvey.receive(e.data.revision,e.data.result);
            else if(e.data.type==='error'){w.terminate();constructionSurvey.fail();}
        };
        w.onerror=()=>{w.terminate();constructionSurvey.fail();};
        w.postMessage({type:'init',footprints,bbox,coverageBoxes});
    }catch{constructionSurvey.fail();}
}
let nycSurveyStarted=false,nycBuildingRequest=0;
function startNycConstructionSurvey(){
    if(!NYC_MODE||nycSurveyStarted)return;
    nycSurveyStarted=true;
    const tiles=NYC_BUILDING_COVERAGE.map(x=>x.bbox);
    const bbox=[Math.min(...tiles.map(b=>b[0])),Math.min(...tiles.map(b=>b[1])),
        Math.max(...tiles.map(b=>b[2])),Math.max(...tiles.map(b=>b[3]))];
    // No phantom continuous coverage: use the union of surveyed windows.
    void loadNycBuildings().then(pack=>initConstructionSurvey(pack.features,bbox,tiles),()=>{
        nycSurveyStarted=false;constructionSurvey.fail();
    });
}
function watchNycBuildingViewport(activeMap:any){
    // A new style on this same map also needs one fresh population of its sources.
    stopNycBuildingViewport();
    if(!NYC_MODE||!activeMap?.getBounds)return;
    const toggle=buildingsToggle;
    let timer:number|undefined,key='',disposed=false;
    const isCurrent=()=>!disposed&&map===activeMap;
    const update=()=>{
        if(!isCurrent()||!toggle?.checked)return;
        const bounds=activeMap.getBounds();
        if(!bounds)return;
        // Cache a slightly expanded viewport to avoid churn during small drags.
        const box=[Math.floor(bounds.getWest()*200)/200-.003,Math.floor(bounds.getSouth()*200)/200-.003,
            Math.ceil(bounds.getEast()*200)/200+.003,Math.ceil(bounds.getNorth()*200)/200+.003];
        const signature=box.join(',');if(key===signature)return;
        key=signature;
        const request=++nycBuildingRequest;
        void loadNycBuildings(box).then(pack=>{
            if(!isCurrent()||request!==nycBuildingRequest)return;
            if(activeMap.setCityBuildings)activeMap.setCityBuildings(pack);
            else updateDataSource('mapped-buildings',pack);
            document.getElementById('map')?.setAttribute('data-building-count',String(pack.features.length));
        },()=>{if(isCurrent()&&request===nycBuildingRequest)key='';});
    };
    const queue=()=>{if(!isCurrent())return;window.clearTimeout(timer);timer=window.setTimeout(update,140);};
    const moved=()=>{
        if(!isCurrent())return;
        queue();
        const control=document.getElementById('atlas-camera-mode');
        if(control){const pitched=(activeMap.getPitch?.()??0)>1;control.textContent=pitched?'2D':'3D';control.setAttribute('aria-pressed',String(pitched));}
    };
    activeMap.on('moveend',moved);
    toggle?.addEventListener('change',queue);
    disposeNycBuildingViewport=()=>{
        disposed=true;
        window.clearTimeout(timer);
        activeMap.off?.('moveend',moved);
        toggle?.removeEventListener('change',queue);
    };
    queue();
}
const surveyWater=createWaterSurvey(NYC_MODE?nycWater:bkkWater);
let waterKey='',waterResult:WaterSurvey|undefined,draftAlignmentKey='',draftAlignment:TrackAlignment;
function seekAlignment(){
    const key=JSON.stringify([simulationRevision,drawingLinePoints]);
    if(key!==draftAlignmentKey){
        draftAlignmentKey=key;
        draftAlignment=prepareTrackAlignment(drawingLinePoints,{pinnedStationAnchors:stations.features.map(f=>f.geometry.coordinates)});
    }
    return draftAlignment;
}
function placedQuote(alignment=seekAlignment()){
    const coordinates=alignment.coordinates;
    const signature=JSON.stringify(coordinates);
    if(signature!==waterKey){waterResult=coordinates.length>=2?surveyWater(coordinates):undefined;waterKey=signature;}
    return reviewTrackBlueprint(alignment,{method:buildMethod,elevation,tracks:trackCount},constructionSurvey.get(),waterResult,simulationProgress.budget);
}
// Only the latest accepted editor gesture owns this extra marker, never the saved network.
let trackAnchorCue:{source:unknown;station:Feature<Point>;point:number[]}|undefined;
function paintDraftOverlays(review:ReturnType<typeof placedQuote>,alignment=seekAlignment()){
    const coordinates=alignment.coordinates,editGuide=mode==='draw-track'?alignment.editGuide:undefined;
    updateDataSource('drawing-line',{type:'FeatureCollection',features:coordinates.length>1?
        [{type:'Feature',geometry:{type:'LineString',coordinates},properties:{}}]:editGuide?
        [{type:'Feature',geometry:{type:'LineString',coordinates:editGuide},properties:{editOnly:true}}]:[]});
    updateDataSource('blueprint-conflicts',{type:'FeatureCollection',features:mode==='draw-track'?
        review.conflicts.map(c=>({type:'Feature',geometry:{type:'Polygon',coordinates:[c.ring,...c.holes]},
            properties:{cost:c.fee,blocked:c.blocked,anchor:c.anchor,sourceId:c.id}})):[]});
    updateDataSource('blueprint-speeds',{type:'FeatureCollection',features:mode==='draw-track'?
        alignment.curves.map(c=>({type:'Feature',geometry:{type:'Point',coordinates:c.anchor},
            properties:{speed:Math.round(c.speedKph),label:formatDraftSpeed(c.speedKph),modeledColor:trackSpeedColor(c.speedKph)}})):[]});
    paintDraftMarker();
}
function paintDraftMarker(){
    // The explicitly armed Move handle still owns the marker, even away from a rounded line.
    const armed=mode==='draw-track'?drawingLinePoints[moveDraftHandle]:undefined;
    const cue=trackAnchorCue;
    if(cue&&(mode!=='draw-track'||stationsToggle?.checked!==false||
        map?.getSource('blueprint-armed-handle')!==cue.source||!stations.features.includes(cue.station)||
        !drawingLinePoints.includes(cue.point)||cue.point[0]!==cue.station.geometry.coordinates[0]||
        cue.point[1]!==cue.station.geometry.coordinates[1]))trackAnchorCue=undefined;
    const point=armed??trackAnchorCue?.point;
    updateDataSource('blueprint-armed-handle',{type:'FeatureCollection',features:point?
        [{type:'Feature',geometry:{type:'Point',coordinates:[...point]},properties:{}}]:[]});
}
function clearTrackAnchorCue(){
    if(!trackAnchorCue)return;
    trackAnchorCue=undefined;
    if(mode==='draw-track')paintDraftMarker();
}
function trackLayoutAtLimit(){
    return lines.features.length+stations.features.length>=1000;
}
const TRACK_LAYOUT_CAP_HINT='Layout limit reached. Remove a station or track before building.';
function guidedTrackStopCount(coordinates:number[][]) {
    if(CAREER_MODE||RUSH_MODE||ARL_MODE||mode!=='draw-track'||isPlaying||
        (lines.features.length&&serviceObjective({stations:stations.features,lines:lines.features},0,false).stage==='service'))return null;
    return connectedStopCount(stations.features,{geometry:{coordinates}});
}
type TrackOnlyOffer={
    scene:typeof map;rails:unknown;stops:unknown;worker:Worker;generation:number;revision:number;
    draft:typeof drawingLinePoints;alignment:TrackAlignment;survey:ReturnType<typeof constructionSurvey.get>;surveyOwner:typeof surveyWorker;
    method:BuildMethod;height:number;tracks:TrackCount;count:number;total:number;
};
type TrackOnlyButton=HTMLButtonElement&{trackOnlyOffer?:TrackOnlyOffer};
function currentTrackOnlyOffer(offer:TrackOnlyOffer){
    return mode==='draw-track'&&leftPanelMode==='construction'&&!ordinaryResetComplete&&
        uiContainer.dataset.mapReady==='true'&&offer.scene===map&&offer.generation===mapGeneration&&
        map?.getSource('lines')===offer.rails&&map.getSource('stations')===offer.stops&&
        simulationWorker===offer.worker&&simulationRevision===offer.revision&&drawingLinePoints===offer.draft&&
        buildMethod===offer.method&&elevation===offer.height&&trackCount===offer.tracks&&
        surveyWorker===offer.surveyOwner&&constructionSurvey.getForNewCheckout()===offer.survey;
}
function renderTrackOnlyOffer(alignment:TrackAlignment,count:number|null,total:number){
    const notice=document.querySelector<HTMLElement>('#build-track-only-warning');
    for(const button of document.querySelectorAll?.<TrackOnlyButton>('[data-map-track-only],[data-build-track-only]')??[]){
        const scene=map,rails=scene?.getSource?.('lines'),stops=scene?.getSource?.('stations');
        const survey=count===null?'pending':constructionSurvey.getForNewCheckout();
        const visible=count!==null&&count<2&&survey!=='pending'&&!!simulationWorker&&typeof rails?.setData==='function'&&!!stops&&
            leftPanelMode==='construction'&&uiContainer.dataset.mapReady==='true'&&!ordinaryResetComplete;
        if(button.hidden===visible)button.hidden=!visible;
        if(button.disabled===visible)button.disabled=!visible;
        if(notice?.nextElementSibling===button){
            const text=visible?(count===1?'1 connected stop.':'0 connected stops.')+' Builds rail only. No train service.':'';
            if(notice.hidden===visible)notice.hidden=!visible;
            if(notice.textContent!==text)notice.textContent=text;
        }
        if(!visible){button.trackOnlyOffer=undefined;continue;}
        const old=button.trackOnlyOffer;
        if(!old||old.count!==count||old.total!==total||old.alignment!==alignment||!currentTrackOnlyOffer(old)){
            button.trackOnlyOffer={scene,rails,stops,worker:simulationWorker,generation:mapGeneration,
                revision:simulationRevision,draft:drawingLinePoints,alignment,survey,surveyOwner:surveyWorker,
                method:buildMethod,height:elevation,tracks:trackCount,count,total};
        }
        const label='Build track only · '+QUOTE_FORMATTER.format(total);
        if(button.textContent!==label)button.textContent=label;
    }
}
function bindTrackOnlyCheckout(button:TrackOnlyButton){
    let pressed:TrackOnlyOffer|null|undefined;
    button.onpointerdown=event=>{pressed=event.isTrusted?button.trackOnlyOffer??null:null;};
    button.onpointercancel=()=>{pressed=null;};
    button.onkeydown=event=>{
        if(event.key!=='Enter'&&event.key!==' ')return;
        if(event.repeat){event.preventDefault();return;}
        pressed=event.isTrusted?button.trackOnlyOffer??null:null;
    };
    button.onclick=event=>{
        const offer=button.trackOnlyOffer;
        const fresh=pressed===offer||(pressed===undefined&&event.detail===0);
        pressed=undefined;
        if(offer&&fresh)handleFinishLineClick(event,offer);
    };
}
function closedStationTrackHint(coordinates:number[][]){
    const first=coordinates[0],last=coordinates.at(-1);
    if(!first||!last||first[0]!==last[0]||first[1]!==last[1]||CAREER_MODE||RUSH_MODE||ARL_MODE||!map?.getSource('stations'))return '';
    const {stationsById,anchors}=serviceStopIndex();
    const start=anchors.get(first.join(','));
    const name=start&&stationsById[start.id]?.properties.name;
    if(!start||typeof name!=='string'||!name.trim()||!coordinates.some(point=>{
        const anchor=anchors.get(point.join(','));
        return anchor&&anchor.id!==start.id;
    }))return '';
    return ' Same stop at both ends. Trains turn back, not loop. Removing the last point may cost less.';
}
function updateCostDisplay() {
    if(!costDisplay)return;
    // Share the current alignment for this synchronous review, not across editor events.
    const alignment=seekAlignment();
    constructionSurvey.set(alignment.coordinates);
    const review=placedQuote(alignment),q=review.quote, hasLine=drawingLinePoints.length>=2, pending=hasLine&&q.coverage==='pending', blocked=hasLine&&q.crossing.blocked;
    paintDraftOverlays(review,alignment);
    const amount=review.breakdown.total===null?'':QUOTE_FORMATTER.format(review.breakdown.total);
    const over=hasLine&&!pending&&!blocked&&q.total>simulationProgress.budget;
    costDisplay.textContent=hasLine&&alignment.problems.length?alignment.problems[0]:blocked?'Water crossing blocked at this elevation':pending?'Pricing placed track…':hasLine?(over?'Over budget: ':'Finish price: ')+amount:'Place two points for a quote';
    costDisplay.dataset.quoteTotal=review.breakdown.total===null?'':String(review.breakdown.total);costDisplay.dataset.waterBlocked=String(blocked);
    costDisplay.dataset.surveyCoverage=q.coverage;costDisplay.dataset.overBudget=String(over);
    const breakdown=document.querySelector<HTMLElement>('[data-site-breakdown]');
    if(breakdown)breakdown.textContent=hasLine&&!pending&&!blocked?'Civil '+QUOTE_FORMATTER.format(q.civil)+' · Mapped mitigation '+QUOTE_FORMATTER.format(q.mappedMitigation)+(q.crossing.surcharge?' · Water '+QUOTE_FORMATTER.format(q.crossing.surcharge):''):'';
    const notes=document.querySelector<HTMLElement>('[data-site-survey]');
    const outside=q.crossing.coverage==='partial'?q.crossing.unknownMeters:null;
    const waterCoverage=outside!==null&&outside>0&&Number.isFinite(outside)
        ? (outside<1?' Less than 1 m lies':' About '+Math.round(outside).toLocaleString('en-US')+' m lie')+
            ' outside the water map. Impacts there are unknown.'
        : q.crossing.coverage==='inside'?'':' Unmapped water impacts are unknown.';
    if(notes){
        const roofFlags=review.conflicts.filter(c=>c.clearance==='rail-at-or-below-reported-roof').length;
        const roofNote=roofFlags?' At '+roofFlags+' crossed footprint'+(roofFlags===1?'':'s')+
            ', planned rail is at or below the reported roof height. Modeled comparison, not an engineering clearance check.':'';
        const wet=q.crossing.wetMeters;
        const knownWet=wet>0?(wet<1?' Less than 1 m of mapped water crossed.':' '+Math.round(wet)+' m of mapped water crossed.'):'';
        notes.textContent=hasLine?surveyCaption(q)+knownWet+waterCoverage+roofNote:
            'Only placed points are billed. The cursor is a guide.';
    }
    const guidance=trackGuidance({points:drawingLinePoints.length,geometryIssue:alignment.problems[0],
        waterBlocked:blocked,surveyPending:pending,overBudget:over,ready:review.ready});
    if(mapPrice){mapPrice.textContent=guidance.reason==='budget'?guidance.priceLabel+' · '+formatCurrency(q.total):guidance.priceLabel||formatCurrency(q.total);
        mapPrice.title=costDisplay.textContent+(hasLine?' · '+surveyCaption(q):'');}
    const angles=document.querySelector<HTMLElement>('[data-alignment-review]');
    if(angles)angles.textContent=hasLine?[
        ...alignment.notes,...review.reasons,
        ...alignment.curves.map(c=>`Curve at handle ${c.controlIndex+1}: ${formatDraftSpeed(c.speedKph)} modeled, radius ${Math.round(c.radiusMeters)} m.`),
        ...(review.conflicts.length?[review.conflicts.length+' mapped building exposures. Fees are game estimates; foundation depth unknown.']:[])
    ].slice(0,7).join(' '):'';
    const layoutCapped=mode==='draw-track'&&trackLayoutAtLimit()&&!RUSH_MODE&&!ARL_MODE;
    const guided=hasLine&&map?.getSource?.('stations')&&alignment.coordinates.length>=2&&!alignment.problems.length
        ?mapHint?.firstTrackCheckout?.count(alignment.coordinates)??null:null;
    const needsStops=guided!==null&&guided<2;
    const priced=guidance.reason==='ready'&&!layoutCapped;
    const blockedFinish=!priced||needsStops;
    mapHint?.firstTrackCheckout?.render(alignment,priced&&needsStops?guided:null,q.total);
    if(finishLineBtn)finishLineBtn.disabled=blockedFinish;
    if(quickFinish)quickFinish.disabled=blockedFinish;
    if(mode==='draw-track'){
        let instructions=(layoutCapped&&guidance.reason==='ready'?'':guidance.instructions)+
            (alignment.editGuide?' Dashed line shows editable handles only.':'');
        if(moveDraftHandle>=0&&moveDraftHandle<drawingLinePoints.length){
            const moveHint=`Tap the new position for handle ${moveDraftHandle+1}.`;
            instructions=guidance.reason==='ready'||guidance.reason==='points'?moveHint:`${instructions} ${moveHint}`;
        }else if(drawingLinePoints.length>=500&&(layoutCapped||guidance.reason!=='ready')){
            instructions+=' 500-point limit. Undo to add more.';
        }
        if(layoutCapped)instructions=TRACK_LAYOUT_CAP_HINT+(instructions?' '+instructions.trimStart():'');
        else if(priced&&needsStops){
            const task=guided===0?'0 connected stops. Snap to two stations.':'1 connected stop. Snap to another station.';
            instructions=(moveDraftHandle>=0?'Tap the new position for handle '+(moveDraftHandle+1)+'. ':'')+
                task+' Build track only pays for rail but creates no train service.';
        }else if(guidance.reason==='ready'){
            if(guided!==null)instructions+=' '+guided+' connected stops.';
            const stops=guided===null&&map?.getSource?.('stations')&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE&&moveDraftHandle<0&&drawingLinePoints.length<500
                ?connectedStopCount(stations.features,{geometry:{coordinates:alignment.coordinates}}):null;
            instructions+=stops===0||stops===1
                ?' This track connects '+(stops===0?'no stops':'one stop')+'. Trains need two stops on this track.'
                :closedStationTrackHint(alignment.coordinates);
        }
        if(RUSH_MODE&&guidance.reason==='ready'&&!trackLayoutAtLimit()&&simulationWorker&&
            uiContainer.dataset.mapReady==='true'&&typeof map?.getSource?.('lines')?.setData==='function')
            instructions+=' During an attempt, Finish restarts Rush Hour at 07:00, even if paused.';
        if(CAREER_MODE&&pendingCareerTrack)instructions=CAREER_TRACK_PENDING+
            (ownsCareerTrackDraft(pendingCareerTrack.draft)?'':' New edits won’t change the submitted track.');
        if(modeHint&&modeHint.textContent!==instructions)modeHint.textContent=instructions;
        if(mapHint&&mapHint.textContent!==instructions)mapHint.textContent=instructions;
    }

}

function currentLayout():Layout{
    return normalizeLayout({lines:lines.features,stations:stations.features});
}

function updateCareerTrackSwitchNote(){
    const note=draftStatus?.unsavedCareerTracks;
    if(note){
        if(note.worker!==simulationWorker||note.writer!==draftWriteGuard)delete draftStatus.unsavedCareerTracks;
        else{
            const live=new Set(lines.features);
            for(const line of note.lines)if(!live.has(line))note.lines.delete(line);
            if(!note.lines.size)delete draftStatus.unsavedCareerTracks;
        }
    }
    const message=draftStatus?.unsavedCareerTracks
        ?'Track built in this tab hasn’t been saved. Export layout copies tracks and stations, but can’t restore Career progress.':'';
    if(careerTrackModeNote){
        if(careerTrackModeNote.textContent!==message)careerTrackModeNote.textContent=message;
        careerTrackModeNote.hidden=!message;
    }
    renderCityCareerTrackNote?.(message);
}
function captureArlReplaySavePlan(route:Feature<LineString>):ArlReplaySavePlan{
    return {worker:simulationWorker,writer:draftWriteGuard,revision:simulationRevision,route,
        fleet:fleetSize(route.properties.fleet),interval:departureInterval(route.properties.interval)};
}

function ownsArlReplaySavePlan(plan:ArlReplaySavePlan){
    return ARL_MODE&&arlState.done&&!isPlaying&&!ordinaryResetComplete&&simulationProgress.simTime===ARL_DRAIN_END&&
        plan.worker===simulationWorker&&plan.writer===draftWriteGuard&&plan.revision===simulationRevision&&
        lines.features.length===1&&lines.features[0]===plan.route&&fleetSize(plan.route.properties.fleet)===plan.fleet&&
        departureInterval(plan.route.properties.interval)===plan.interval;
}

function endedArlFleetMessage(line:Feature<LineString>,hasTimetable:boolean){
    const failure=draftStatus?.arlReplaySaveFailure;
    if(failure?.route===line&&ownsArlReplaySavePlan(failure)){
        return 'Replay same morning uses these settings in this tab. '+(failure.outcome==='updated-elsewhere'
            ?'Another tab updated the save, so these settings weren’t saved.'
            :'These settings weren’t saved. Keep this tab open.');
    }
    return hasTimetable?'Assigned trains and departures apply when you choose Replay same morning.':
        'Assigned trains apply when you choose Replay same morning.';
}

function storeLayout(nextArlPlan?:ArlReplaySavePlan):SaveOutcome {
    if (!draftStatus||suppressSave)return 'skipped';
    const status=draftStatus,oldArlFailure=status.arlReplaySaveFailure;
    const requested=nextArlPlan??oldArlFailure;
    const arlPlan=requested&&ownsArlReplaySavePlan(requested)?requested:undefined;
    let arlOutcome:'saved'|'updated-elsewhere'|'unavailable'|undefined;
    const unsavedCareerTracks=draftStatus.unsavedCareerTracks;
    // Retain the normal autosave throttle even when this tab cannot write.
    lastProgressSave=Date.now();
    try {
        const result=draftWriteGuard?.save(()=>({lines:lines.features,stations:stations.features}),
            RUSH_MODE?rushOpeningProgress(rushCapitalBudget):simulationProgress);
        if(result?.kind==='conflict'){
            arlOutcome='updated-elsewhere';
            draftStatus.textContent=manualSaveMessage('updated-elsewhere',0);
            if(draftStatus.ownerDocument?.getElementById('metro-starter-save'))showStarterSaveReceipt('updated-elsewhere',false);
            try{draftStatus.reflectTrackFinishSave?.('updated-elsewhere');}catch{}
            return 'updated-elsewhere';
        }
        if(result?.kind==='too-large'&&!RUSH_MODE&&!ARL_MODE){
            draftStatus.textContent=manualSaveMessage('too-large',0);
            try{draftStatus.reflectTrackFinishSave?.('too-large');}catch{}
            return 'too-large';
        }
        if(result?.kind!=='saved'){
            arlOutcome='unavailable';
            draftStatus.textContent=manualSaveMessage('unavailable',0);
            return 'unavailable';
        }
        arlOutcome='saved';
        if(unsavedCareerTracks&&unsavedCareerTracks===draftStatus.unsavedCareerTracks)delete draftStatus.unsavedCareerTracks;
        lastSavedTimestamp=result.savedAt;
        savedMinute=Math.floor(simulationProgress.simTime/60);
        draftStatus.textContent=RUSH_MODE?'Rush Hour setup saved. A reload restarts at 07:00.':
            ARL_MODE?'Historical replay setup saved. Reload restarts at 07:00.':'Layout, balance, and clock saved on this device.';
        const notice=draftStatus.ownerDocument?.getElementById('metro-starter-save');
        if(notice){
            // A save in this document's active slot succeeded. Don't detach a focused Dismiss.
            const earlier=notice.dataset?.earlierDemoSave;
            if(notice.contains(notice.ownerDocument.activeElement)||earlier){
                const label=notice.querySelector('span');
                const message=(notice.dataset?.demoSaveReceipt?'Demo layout saved on this device.':'Starter saved on this device.')+
                    (earlier?' Earlier Save now: '+earlier:'');
                const detailed=notice.dataset?.demoSaveReceipt==='resolved'&&notice.classList.contains('info-banner');
                if(label&&!detailed&&label.textContent!==message)label.textContent=message;
                if(notice.dataset?.demoSaveReceipt)notice.dataset.demoSaveReceipt='resolved';
                notice.classList.replace('error-banner','info-banner');
            }else notice.remove();
        }
        // This write is already committed; a retired notice cannot change its result.
        try{draftStatus.reflectTrackFinishSave?.('saved');}catch{}
        return 'saved';
    }catch{
        arlOutcome??='unavailable';
        draftStatus.textContent=manualSaveMessage('unavailable',0);
        return 'unavailable';
    }finally{
        // Later Save now can clear a warning only for the same successfully saved setup.
        if(arlPlan&&arlOutcome&&(oldArlFailure||arlOutcome!=='saved')&&draftStatus===status&&
            status.arlReplaySaveFailure===oldArlFailure&&ownsArlReplaySavePlan(arlPlan)){
            if(arlOutcome==='saved')delete status.arlReplaySaveFailure;
            else status.arlReplaySaveFailure={...arlPlan,outcome:arlOutcome};
            if(!nextArlPlan&&panelOpen&&leftPanelMode==='route-details'&&selectedLineId===arlPlan.route.id){
                const row=routeDetailsPanel?.querySelector<HTMLElement>('[data-fleet-message]');
                const message=endedArlFleetMessage(arlPlan.route,!!currentEndedArlTimetable(arlPlan.route));
                if(row&&row.textContent!==message)row.textContent=message;
            }
        }
        if(unsavedCareerTracks){try{updateCareerTrackSwitchNote();}catch{}}
    }
}

function showStarterSaveReceipt(outcome:SaveOutcome,mount=true,owner?:'bangkok-demo'){
    if(outcome!=='unavailable'&&outcome!=='updated-elsewhere')return;
    const recovery=outcome==='updated-elsewhere'
        ?'Another tab changed this save. Keep this tab open and export tracks and stations before reloading.'
        :draftWriteGuard
            ?'Keep this tab open. Use Save now in Build or export tracks and stations before closing.'
            :'This tab can’t save. Export tracks and stations before reloading.';
    const doc=draftStatus?.ownerDocument;
    let notice=doc?.getElementById('metro-starter-save');
    if(mount&&owner==='bangkok-demo'){
        const manual=doc?.getElementById('metro-manual-save');
        if(manual){
            const earlier=manual.querySelector('span')?.textContent;
            const simple=(['saved','updated-elsewhere','unavailable','skipped'] as const).some(kind=>earlier===manualSaveMessage(kind,0));
            if(!notice||manual.contains(doc.activeElement)){
                notice?.remove();
                // Retire the old manual timeout without detaching its Dismiss button.
                manual.id='metro-starter-save';
                notice=manual;
            }else manual.remove();
            if(earlier&&!simple)notice.dataset.earlierDemoSave=earlier;
        }
        if(notice){
            notice.dataset.demoSaveReceipt='pending';
            notice.classList.replace('info-banner','error-banner');
        }
    }
    const earlier=notice?.dataset?.earlierDemoSave;
    const demo=owner==='bangkok-demo'||!!notice?.dataset?.demoSaveReceipt;
    const message=(demo?'The demo was built, but it was not saved. ':'The starter was built, but it was not saved. ')+
        recovery+(earlier?' Earlier Save now: '+earlier:'');
    if(notice){
        // A later exact conflict changes the recovery action, not which Dismiss owns focus.
        const label=notice.classList.contains('error-banner')&&notice.dataset?.demoSaveReceipt!=='resolved'?notice.querySelector('span'):null;
        if(label&&label.textContent!==message)label.textContent=message;
    }else if(mount){
        const shown=showBanner(message,'metro-starter-save','error-banner',0);
        if(shown&&owner==='bangkok-demo')shown.dataset.demoSaveReceipt='pending';
    }
}

let pendingSandboxFare:{owner:Worker;revision:number;choices:FareCents[]}|undefined;
let sandboxFareSaveFailure:{owner:Worker;revision:number;cents:FareCents;message:string}|undefined;
function renderSandboxFareSaveFailure(container=routeDetailsPanel){
    if(CAREER_MODE||RUSH_MODE||ARL_MODE)return;
    const note=container?.querySelector<HTMLElement>('#sandbox-fare-save');
    if(!note)return;
    const failure=sandboxFareSaveFailure;
    const text=failure?.owner===simulationWorker&&failure?.revision===simulationRevision&&
        failure.cents===fareCents(simulationProgress.fareCents)?failure.message:'';
    const hidden=!text;
    if(note.hidden!==hidden)note.hidden=hidden;
    if(note.textContent!==text)note.textContent=text;
}
function rememberSandboxFareSave(cents:FareCents,outcome:SaveOutcome){
    const prefix=formatLedger(cents/100)+' fare applied here, but ';
    const message=outcome==='updated-elsewhere'?prefix+'another tab updated the save, so this attempt was blocked.':
        outcome==='too-large'?prefix+'the layout was too large to save.':
        outcome==='unavailable'?prefix+'this save failed. Keep this tab open.':'';
    sandboxFareSaveFailure=message?{owner:simulationWorker,revision:simulationRevision,cents,message}:undefined;
    renderSandboxFareSaveFailure();
}
function runManualSave(){
    const result=storeLayout();
    const unfinished=drawingLinePoints.length>0||!!blueprintMemory.summary||
        (mode==='draw-track'&&(draftUndo.length>0||draftRedo.length>0));
    let message=manualSaveMessage(result,Number(unfinished),result==='saved'?draftStatus.textContent??undefined:undefined);
    if(CAREER_MODE&&result!=='skipped'){
        const pending=pendingCareerTrack??pendingCareerStop;
        if(pending&&pending.owner===simulationWorker&&pending.baseRevision===simulationRevision){
            const item='line' in pending?'track':'station';
            message+=` The submitted ${item} was still awaiting confirmation`+(result==='saved'
                ?' and wasn’t included in this save. Keep this tab open for the result.'
                :' and wasn’t in the local layout.');
        }
    }
    if(result==='saved'&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE&&pendingSandboxFare?.owner===simulationWorker&&
        pendingSandboxFare?.revision===simulationRevision){
        const chosen=pendingSandboxFare.choices.at(-1);
        if(chosen!==undefined){
            const savedFare=fareCents(simulationProgress.fareCents);
            message+=` Saved fare: ${formatLedger(savedFare/100)}. `+(chosen===savedFare
                ?'The latest fare selection is still awaiting confirmation.'
                :`The selected ${formatLedger(chosen/100)} fare is still pending and was not included.`);
        }
    }
    draftStatus.textContent=message;
    const demoReceipt=draftStatus.ownerDocument?.getElementById('metro-starter-save');
    if(demoReceipt?.dataset?.demoSaveReceipt){
        if(demoReceipt.dataset.demoSaveReceipt==='pending'&&(result==='updated-elsewhere'||result==='unavailable')){
            showStarterSaveReceipt(result,false);
        }else{
            const label=demoReceipt.querySelector('span'),earlier=demoReceipt.dataset.earlierDemoSave;
            const combined=message+(earlier?' Earlier Save now: '+earlier:'');
            if(label&&label.textContent!==combined)label.textContent=combined;
            demoReceipt.classList.replace(result==='saved'?'error-banner':'info-banner',result==='saved'?'info-banner':'error-banner');
        }
        return;
    }
    showBanner(message,'metro-manual-save',result==='saved'?'info-banner':'error-banner',result==='saved'?6000:12000);
}

function updateProgressDisplay(previousTickBudget?:number) {
    const {simTime, budget} = simulationProgress;
    const day = Math.floor(simTime / 86400) + 1;
    const hour = Math.floor((simTime % 86400) / 3600);
    const minute = Math.floor((simTime % 3600) / 60);
    timeDisplay.textContent = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    timeDisplay.title='Day '+day+' · 1 real second ≈ '+gameMinutesPerRealSecond(playbackPace)+' game minutes';
    budgetDisplay.textContent=formatBudget(budget);
    if(mode==='draw-track'&&drawingLinePoints.length>=2&&costDisplay?.dataset.quoteTotal){
        const over=costDisplay.dataset.waterBlocked!=='true'&&Number(costDisplay.dataset.quoteTotal)>budget;
        if(String(over)!==costDisplay.dataset.overBudget)updateCostDisplay();
    }
    updateFundingDisplay();
    const farePicker=document.querySelector<HTMLSelectElement>('[data-fare-policy]');
    const activeFare=String(fareCents(simulationProgress.fareCents));
    if(farePicker&&farePicker.value!==activeFare)farePicker.value=activeFare;
    for(const item of document.querySelectorAll('[data-ledger-budget]'))
        if(item.textContent!==budgetDisplay.textContent)item.textContent=budgetDisplay.textContent;
    const crossingHint=previousTickBudget!==undefined&&previousTickBudget<STATION_BUILD_COST&&budget>=STATION_BUILD_COST&&
        mode==='place-station'&&!RUSH_MODE&&!ARL_MODE&&stationsToggle?.checked===false&&mapHint?.isConnected&&
        mapHint.dataset.stationBudgetRefusal===undefined?mapHint:null;
    clearResolvedStationBudgetHint(budget);
    // Explicit budget refusals already recover above. A newly affordable hidden Stop
    // can update only its existing normal guidance, once on the accepted clock change.
    if(crossingHint&&mapHint===crossingHint&&crossingHint.isConnected&&stationsToggle?.checked===false)refreshStopLayerHint();
}
function payForConstruction(cost: number) {
    if(CAREER_MODE)cost=Math.round(cost*100)/100;
    if(RUSH_MODE)rushCapitalBudget=rushCapitalAfterBuild(rushCapitalBudget,cost);
    simulationProgress = normalizeProgress({
        ...simulationProgress,
        budget: simulationProgress.budget - cost
    });
    updateProgressDisplay();
    simulationWorker.postMessage({ type: 'BUILD_INFRASTRUCTURE', payload: { cost } });
}
function removePracticeSites() {
    practiceMarkers.forEach(marker => marker.remove());
    practiceMarkers = [];
    if (practiceButton) {
        practiceButton.textContent = 'Show practice stops';
        practiceButton.setAttribute('aria-pressed','false');
    }
}
function practicePinsAreDecorative(){
    return mode==='set-origin'||mode==='set-destination'||mode==='delete';
}

function togglePracticeSites(event?:MouseEvent) {
    if (practiceMarkers.length) { removePracticeSites(); return; }
    const owner=map,stationSource=owner?.getSource('stations');
    if (!stationSource) return;
    const source=practiceButton;
    const canvas=event?.isTrusted&&event.detail===0&&event.currentTarget===source&&document.activeElement===source&&
        !NYC_MODE&&!RUSH_MODE&&!ARL_MODE&&owner instanceof SchematicMap&&uiContainer.dataset.mapReady==='true'&&
        panelOpen&&leftPanelMode==='construction'&&mode==='none'&&stations.features.length<2&&!blueprintMemory.summary&&
        visibleLayerControl(source)&&getComputedStyle(source).visibility==='visible'&&canTransferCanvasFocus()?owner.getCanvas():null;
    practiceMarkers = PRACTICE_SITES.map(site => {
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.className = 'practice-pin';
        pin.textContent = site.label;
        pin.title = site.name;
        pin.setAttribute('aria-label', site.name);
        pin.inert=practicePinsAreDecorative();
        pin.addEventListener('click', event => {
            // A disabled guide or a retired marker cannot turn another tool into a paid build.
            if(practicePinsAreDecorative()||map!==owner||!pin.isConnected||pin.inert)return;
            event.preventDefault();
            event.stopPropagation();
            if (mode !== 'place-station' && mode !== 'draw-track') setMode('place-station');
            onMapClick({
                point: owner.project(site.center),
                lngLat: {lng:site.center[0],lat:site.center[1]}
            });
        });
        const marker=owner instanceof SchematicMap ? owner.addMarker(pin,site.center) :
            new maplibregl.Marker({element:pin}).setLngLat(site.center).addTo(owner);
        return {button:pin,remove:()=>marker.remove()};
    });
    const opened=practiceMarkers;
    practiceButton.textContent = 'Hide practice stops';
    practiceButton.setAttribute('aria-pressed','true');
    const bounds = new maplibregl.LngLatBounds(PRACTICE_SITES[0].center,PRACTICE_SITES[1].center);
    const phone = matchMedia('(max-width:700px)').matches;
    map.fitBounds(bounds, {
        padding: phone ? {top:150,bottom:385,left:55,right:55} : {top:110,bottom:150,left:340,right:340},
        maxZoom: 14.3, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450
    });
    if (stations.features.length < 2 && mode === 'none') setMode('place-station');
    // Return keyboard access to the map without focusing a practice pin that can spend money.
    if(!canvas||map!==owner||owner.getCanvas()!==canvas||owner.getSource('stations')!==stationSource||
        uiContainer.dataset.mapReady!=='true'||practiceMarkers!==opened||opened.some(({button})=>!button.isConnected||button.inert)||
        panelOpen||leftPanelMode!=='construction'||mode!=='place-station'||source!==practiceButton||
        !leftPanelContainer.hidden||!leftPanelContainer.inert||visibleLayerControl(source))return;
    const active=document.activeElement;
    if((active===source||active===document.body||active===null)&&canTransferCanvasFocus()&&
        canvas.tabIndex>=0&&visibleLayerControl(canvas)&&getComputedStyle(canvas).visibility==='visible')canvas.focus({preventScroll:true});
}
const BANGKOK_STARTER_SAVE_CONFLICT='This Bangkok save changed in another tab. Nothing was built or charged. Reload to open it.';
function bangkokDemoBuildCost(){
    return demoCoordinates.length*STATION_BUILD_COST+
        demoCoordinates.slice(1).reduce((sum,point,i)=>sum+turfDistance(demoCoordinates[i],point)*5000,0);
}
function fitCompactBangkokOpening(scene:SchematicMap,points:number[][],maxZoom:number,northUp=false,inspector?:DOMRect):boolean{
    const frame=scene.getCanvas().getBoundingClientRect();
    const dock=uiContainer.querySelector('.transit-dock')?.getBoundingClientRect();
    const masthead=uiContainer.querySelector('.subway-masthead')?.getBoundingClientRect();
    const utilities=uiContainer.querySelector('.ap-utilities')?.getBoundingClientRect();
    if(!dock?.width||!dock.height||dock.right<=frame.left||dock.left>=frame.right||
        !masthead?.width||!masthead.height||!utilities?.width||!utilities.height)return false;
    const panel=inspector?serviceFitInsets(frame,inspector):null;
    if(inspector&&!panel)return false;
    const padding={left:Math.max(28,masthead.left-frame.left+15,panel?.left??0),right:Math.max(57,frame.right-utilities.right+15,panel?.right??0),
        top:Math.max(78,Math.max(masthead.bottom,utilities.bottom)-frame.top+22,panel?.top??0),
        bottom:Math.max(12,frame.bottom-dock.top+12,panel?.bottom??0)};
    if(![frame.width,frame.height,padding.left,padding.right,padding.top,padding.bottom].every(Number.isFinite)||
        frame.width-padding.left-padding.right<64||frame.height-padding.top-padding.bottom<64)return false;
    return scene.fitRoutePath(points,padding,maxZoom,(points[0][1]+points[points.length-1][1])/2,null,northUp);
}
function startDemo(express=false) {
    if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack)){showErrorBanner(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);return;}
    if(NYC_MODE){startNewYork();return;}
    if (!map?.getSource('lines') || lines.features.length || stations.features.length) return;
    if(!RUSH_MODE&&!ARL_MODE&&draftWriteGuard?.revisionStatus()==='conflict'){
        showErrorBanner(BANGKOK_STARTER_SAVE_CONFLICT);return;
    }
    const sites = [
        {name:'Wang Burapha',center:demoCoordinates[0]},
        {name:'Sam Yan',center:demoCoordinates[1]},
        {name:'Lumphini',center:demoCoordinates[2]},
    ];
    const coordinates = sites.map(site=>site.center);
    const cost=bangkokDemoBuildCost();
    if (cost>simulationProgress.budget) { showErrorBanner('This budget cannot fund the starter line. Use a smaller design.'); return; }
    setPlaying(false);
    payForConstruction(cost);
    const layout=normalizeLayout({
        stations:sites.map((site,i)=>({type:'Feature',id:i+1,geometry:{type:'Point',coordinates:site.center},
            properties:{id:i+1,name:site.name,cost:STATION_BUILD_COST}})),
        lines:express?[
            {type:'Feature',id:1,geometry:{type:'LineString',coordinates},
                properties:{id:1,color:'#007B6B',cost:cost-3*STATION_BUILD_COST,fleet:4}},
            {type:'Feature',id:2,geometry:{type:'LineString',coordinates},
                properties:{id:2,color:'#C44E25',cost:0,fleet:4,sharedWith:1}}
        ]:coordinates.slice(1).map((end,i)=>({
            type:'Feature',id:i+1,geometry:{type:'LineString',coordinates:[coordinates[i],end]},
            properties:{id:i+1,color:i===0?'#007B6B':'#C44E25',cost:turfDistance(coordinates[i],end)*5000,fleet:STARTER_LOCAL_TRAINS}
        }))
    });
    const saved=loadScenario(layout);
    removePracticeSites();
    const bounds = new maplibregl.LngLatBounds();
    for(const point of coordinates)bounds.extend(point as [number,number]);
    const phone=matchMedia('(max-width:700px)').matches;
    const padding=phone?{top:126,bottom:400,left:42,right:42}:{top:105,bottom:145,left:345,right:110};
    const maxZoom=13.25;
    // On a short Simple canvas the legacy padding can have no usable rectangle at all.
    // Leave any feasible first fit alone; only the real compact Sandbox Run can reveal this one.
    const compactScene=phone&&panelOpen&&leftPanelMode==='construction'&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE&&
        uiContainer.dataset.mapReady==='true'&&map instanceof SchematicMap&&map.getCanvas().clientWidth>0&&
        map.getCanvas().clientHeight>0&&!map.hasPaddedFitViewport(padding)?map:null;
    const opening=compactScene&&{source:compactScene.getSource('lines'),canvas:compactScene.getCanvas(),revision:simulationRevision,
        selectedStop:selectedStationId,selectedRoute:selectedLineId};
    map.fitBounds(bounds,{padding,maxZoom,duration:0});
    // Starting service leaves Track; it is not the player's explicit Clear blueprint action.
    setMode('none',mode==='draw-track'&&!RUSH_MODE&&!ARL_MODE?'workspace':'normal');
    setPlaying(true);
    if(compactScene&&opening?.source&&map===compactScene&&compactScene.getSource('lines')===opening.source&&
        compactScene.getCanvas()===opening.canvas&&uiContainer.dataset.mapReady==='true'&&uiContainer.dataset.panel==='map'&&
        isPlaying&&!panelOpen&&leftPanelContainer.hidden&&leftPanelContainer.inert&&leftPanelMode==='construction'&&mode==='none'&&
        simulationRevision===opening.revision&&lines.features===layout.lines&&stations.features===layout.stations&&
        selectedStationId===opening.selectedStop&&selectedLineId===opening.selectedRoute)
        fitCompactBangkokOpening(compactScene,coordinates,maxZoom);
    if(isPlaying&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE)showStarterSaveReceipt(saved,true,'bangkok-demo');
    renderFirstService();
}

function startNewYork():StarterResult{
    const fail=(message:string):StarterResult=>{if(modeHint)modeHint.textContent=message;return {built:false,message};};
    if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack))return fail(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);
    if(!NYC_MODE||!map?.getSource('lines'))return fail('The map is not ready yet.');
    if(lines.features.length||stations.features.length)return fail('This starter needs an empty New York layout. Your existing layout was kept.');
    if(draftWriteGuard?.revisionStatus()==='conflict')
        return fail('This New York save changed in another tab. Nothing was built or charged. Reload to open it.');
    try{
        const current=loadDraft(localStorage);
        if(current&&(current.savedAt>lastSavedTimestamp||current.layout.lines.length||current.layout.stations.length)){
            return fail('New York already has a newer save. Refresh to load it.');
        }
    }catch{return fail('Could not check the New York save; nothing was replaced.');}
    if(nycDemandState!=='ready')return fail('The New York commute data is not ready. Nothing was charged.');
    if(NYC_CORRIDOR_COST>simulationProgress.budget)return fail('Not enough construction funds for this route.');
    const layout=nycCorridorLayout();
    setPlaying(false);
    payForConstruction(NYC_CORRIDOR_COST);
    const saved=loadScenario(layout);
    if(mode!=='none')setMode('none',mode==='draw-track'?'workspace':'normal');
    fitCityCorridor();
    setPlaying(true);
    showStarterSaveReceipt(saved);
    return {built:true};
}
const unionL=[...NYC_PLATFORM.L03],unionSix=[...NYC_PLATFORM[635]];
const samePoint=(a:number[],b:number[])=>Math.abs(a[0]-b[0])<1e-7&&Math.abs(a[1]-b[1])<1e-7;
const matchesQ=(l:Feature<LineString>)=>samePoint(l.geometry.coordinates[0],[...NYC_Q_HEADER])&&
    l.geometry.coordinates.some(p=>samePoint(p,[...NYC_PLATFORM.R20]));
const mappedRouteBadge=(l:Feature<LineString>)=>!NYC_MODE||l.properties.sharedWith?null:
    matchesQ(l)?'Q':samePoint(l.geometry.coordinates[0],[-74.002578,40.739777])&&l.geometry.coordinates.some(p=>samePoint(p,unionL))?'L':
    samePoint(l.geometry.coordinates[0],[-73.976848,40.751776])&&l.geometry.coordinates.some(p=>samePoint(p,unionSix))?'6':null;
const usesUnion=(point:number[])=>stations.features.some(f=>samePoint(f.geometry.coordinates,point))&&
    lines.features.some(l=>l.geometry.coordinates.some(p=>samePoint(p,point)));
let qButton:HTMLButtonElement|undefined,qPack:BrooklynPack|undefined,qLoading=false;
function nycLayoutInterchanges(){
    // Match the Worker's numeric-ID order and exact platform occupancy.
    const ordered=Object.values(Object.fromEntries<{id:number;coords:number[]}>(stations.features.map(s=>
        [String(s.properties.id),{id:s.properties.id,coords:s.geometry.coordinates}] as const)));
    const anchors=indexTrackStops(ordered);
    const patterns=lines.features.map(line=>{
        const {distance,stops}=walkTrackChainage(line.geometry.coordinates,anchors,turfDistance);
        return {line,length:distance,stationDistances:servedStops(stops,Number.isInteger(line.properties.sharedWith))};
    });
    const served=nycInterchangeServedIds(patterns);
    const graph=nycInterchanges(ordered.map(s=>({...s,served:served.has(s.id)})));
    const badgesAtStop=(id:number|string)=>patterns.flatMap(pattern=>{
        const badge=mappedRouteBadge(pattern.line);
        return badge&&nycInterchangeServedIds([pattern]).has(id)?[badge]:[];
    });
    return {...graph,badgesAtStop};
}
function refreshSix(){
    if(!sixButton)return;
    const exists=usesUnion(unionSix),hasL=usesUnion(unionL),hasQ=lines.features.some(matchesQ);
    sixButton.hidden=!hasL||exists;
    if(qButton){
        qButton.hidden=!hasL||!exists||hasQ;
        // Leave the exact review control focusable. qLoading still gates its action.
        if(qLoading)qButton.setAttribute('aria-disabled','true');else qButton.removeAttribute('aria-disabled');
        if(!qButton.hidden){
            const label=qLoading?'Loading the Q alignment…':qPack?
                'Add the Q · '+formatCurrency(buildQProposal(qPack,nextStationId,nextLineId).cost):'Review the Q to Brooklyn';
            if(qButton.textContent!==label)qButton.textContent=label;
        }
    }
    if(map?.getSource('nyc-interchange')){
        const graph=nycLayoutInterchanges();
        updateDataSource('nyc-interchange',{type:'FeatureCollection',features:graph.links.map(({a,b,seconds})=>({
            type:'Feature',properties:{seconds},geometry:{type:'LineString',coordinates:[a.coords,b.coords]}
        }))});
    }
}
function canExtendNYCSave(){
    const revision=draftWriteGuard?.revisionStatus();
    if(revision==='current')return true;
    showErrorBanner(revision==='conflict'
        ?'This New York save changed in another tab. Nothing was built or charged. Export any unsaved layout before reloading.'
        :'Could not check the current New York save. Nothing was built or charged.');
    return false;
}
function captureNYCCappedDraftRefresh(scene:NonNullable<typeof map>,source:unknown,addition:Layout){
    const capped=lines.features.length+stations.features.length+addition.lines.length+addition.stations.length===1000;
    if(!capped&&(mode!=='draw-track'||!panelOpen||drawingLinePoints.length<3))return;
    const quote=costDisplay,workbench=leftPanelContainer,points=drawingLinePoints,revision=simulationRevision;
    const owns=()=>source&&map===scene&&scene.getSource('lines')===source&&uiContainer.dataset.mapReady==='true'&&
        mode==='draw-track'&&panelOpen&&leftPanelMode==='construction'&&leftPanelContainer===workbench&&
        drawingLinePoints===points&&points.length>=2&&quote&&quote===costDisplay&&workbench.contains(quote)&&visibleLayerControl(quote);
    if(!owns())return;
    // A new platform at an interior handle can remove a fillet and change the price of an open draft.
    const drawingSource=capped?null:scene.getSource('drawing-line');
    if(!capped&&(!drawingSource||!addition.stations.some(({geometry:{coordinates:[x,y]}})=>
        points.some((point,i)=>i>0&&i<points.length-1&&point[0]===x&&point[1]===y))))return;
    const preparedBefore=capped?'':JSON.stringify(seekAlignment().coordinates);
    return ()=>{
        if(!owns()||simulationRevision!==revision+1||lines.features.at(-1)!==addition.lines.at(-1)||
            stations.features.at(-1)!==addition.stations.at(-1))return;
        const changed=capped?lines.features.length+stations.features.length===1000:
            drawingSource===scene.getSource('drawing-line')&&JSON.stringify(seekAlignment().coordinates)!==preparedBefore;
        if(changed)updateCostDisplay();
    };
}
function selectAndFitNYCExtension(scene:NonNullable<typeof map>,source:unknown,route:Feature<LineString>,combined:boolean){
    const compact=matchMedia('(max-width:700px)').matches;
    const measured=compact&&scene instanceof SchematicMap;
    if(!measured){
        if(map===scene){
            const bounds=new maplibregl.LngLatBounds();
            const points=combined?lines.features.flatMap(line=>line.geometry.coordinates):route.geometry.coordinates;
            for(const point of points)bounds.extend(point as [number,number]);
            if(combined)scene.fitBounds(bounds,{padding:{top:80,bottom:95,left:55,right:55},duration:0});
            else scene.fitBounds(bounds,{padding:compact?{top:75,bottom:110,left:30,right:45}:{top:85,bottom:100,left:280,right:70},
                duration:0,retainPadding:false,maxZoom:13.3});
        }
        setSelectedLine(route.id);
        return;
    }

    const revision=simulationRevision;
    setSelectedLine(route.id);
    // Keep the sheet open and only fit the live purchase in its current Simple scene.
    if(map!==scene||!source||scene.getSource('lines')!==source||uiContainer.dataset.mapReady!=='true'||
        simulationRevision!==revision||selectedLineId!==route.id||route.id===undefined||
        !lines.features.includes(route)||!panelOpen||leftPanelMode!=='construction'||mode!=='none')return;
    const lineId=combined?null:route.id;
    const geometry=serviceFitGeometry(lines.features,lineId);
    const padding=serviceFitInsets(scene.getCanvas().getBoundingClientRect(),leftPanelContainer.getBoundingClientRect());
    if(!geometry||!padding)return;
    const {points,bounds}=geometry;
    scene.fitRoutePath(points,padding,combined?15:13.3,(bounds.north+bounds.south)/2,lineId);
}
function showNYCExtensionReceipt(message:string,saved:SaveOutcome,timeout:number){
    const note=saved==='updated-elsewhere'?'Built in this tab, but not saved: another tab changed this save.':
        (saved==='unavailable'||saved==='too-large')?'The first save attempt failed. Check Save status in Build.':'';
    // The existing build checkpoint may save later, so a failed write is an attempt, not a final result.
    showBanner(note?message+(message.endsWith('.')?' ':'. ')+note:message,
        'info-banner',note?'error-banner':'info-banner',timeout);
}
async function addNewYorkQ(){
    if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack)){showErrorBanner(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);return;}
    if(!NYC_MODE)return;
    const scene=map,source=scene?.getSource('lines');
    if(!scene||!source||!usesUnion(unionL)||!usesUnion(unionSix)||lines.features.some(matchesQ)||qLoading)return;
    if(!qPack){
        qLoading=true;refreshSix();
        try{
            qPack=await loadNycBrooklynService('broadway-brooklyn');
            buildQProposal(qPack,nextStationId,nextLineId);
            if(qButton)qButton.title='Review the corridor price, then click again to build it.';
        }catch{qPack=undefined;showErrorBanner('The Q timetable and alignment are not available. Nothing was built or charged.');}
        finally{qLoading=false;refreshSix();}
        return;
    }
    let prepared:ReturnType<typeof buildQProposal>;
    try{
        prepared=buildQProposal(qPack,nextStationId,nextLineId);
    }catch{showErrorBanner('The Q plan could not be checked. Nothing was charged.');return;}
    const {layout,cost}=prepared;
    if(stations.features.length+lines.features.length+layout.stations.length+1>1000||cost>simulationProgress.budget){
        showErrorBanner('The Q needs more construction budget or room in your layout. Nothing was charged.');return;
    }
    if(layout.stations.some(s=>stations.features.some(p=>samePoint(p.geometry.coordinates,s.geometry.coordinates)))){
        showErrorBanner('A station already occupies this alignment. Your existing layout has not changed.');return;
    }
    if(!canExtendNYCSave())return;
    const refreshDraft=captureNYCCappedDraftRefresh(scene,source,layout);
    payForConstruction(cost);
    nextStationId+=layout.stations.length;nextLineId++;
    stations.features.push(...layout.stations);lines.features.push(...layout.lines);
    updateDataSource('lines',lines);updateDataSource('stations',stations);
    const saved=updateSimulationNetwork(true,true);
    selectAndFitNYCExtension(scene,source,layout.lines[0],false);
    const graph=nycLayoutInterchanges();
    const onQ=(coords:readonly number[])=>[NYC_PLATFORM.R20,NYC_PLATFORM.Q01].some(p=>samePlatformPoint(coords,p));
    const qLinks=graph.links.filter(({a,b})=>onQ(a.coords)||onQ(b.coords));
    const named=qLinks.length===3&&qLinks.every(({a,b})=>{
        const other=onQ(a.coords)?b:a;
        return graph.badgesAtStop(other.id).includes(samePlatformPoint(other.coords,NYC_PLATFORM.L03)?'L':'6');
    });
    showNYCExtensionReceipt(named?'Q now connects to L and 6 via Union Square, and 6 via Canal St.':qLinks.length===3?
        'Q corridor added. Mapped transfers at Union Square and Canal St.':qLinks.length?
        'Q corridor added. Check the map for available transfers.':'Q corridor added. It has no mapped transfers on this layout.',
        saved,7000);
    refreshDraft?.();
}
function addNewYorkSix(){
    if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack)){showErrorBanner(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);return;}
    if(!NYC_MODE)return;
    const scene=map,source=scene?.getSource('lines');
    if(!scene||!source||!usesUnion(unionL)||usesUnion(unionSix))return;
    if(stations.features.length+lines.features.length+11>1000){showErrorBanner('This layout is too large to add the 6 corridor.');return;}
    if(NYC_SIX_COST>simulationProgress.budget){showErrorBanner('Not enough construction funds to build the 6.');return;}
    const extension=nycSixLayout(nextStationId,nextLineId);
    if(extension.stations.some(s=>stations.features.some(p=>samePoint(p.geometry.coordinates,s.geometry.coordinates)))){
        showErrorBanner('An existing station occupies this corridor. It has not been replaced.');return;
    }
    if(!canExtendNYCSave())return;
    const refreshDraft=captureNYCCappedDraftRefresh(scene,source,extension);
    payForConstruction(NYC_SIX_COST);
    nextStationId+=extension.stations.length;nextLineId++;
    stations.features.push(...extension.stations);lines.features.push(...extension.lines);
    updateDataSource('lines',lines);updateDataSource('stations',stations);
    const saved=updateSimulationNetwork(true,true);
    selectAndFitNYCExtension(scene,source,extension.lines[0],true);
    showNYCExtensionReceipt(nycLayoutInterchanges().hasOriginalPair?'Union Square transfer opened · MTA minimum 3 min':
        '6 corridor added. The original Union Square platform link is unavailable on this layout.',saved,7500);
    refreshDraft?.();
}
function fitCityCorridor(){
    if(!map||!lines.features[0]?.geometry.coordinates.length)return;
    const b=new maplibregl.LngLatBounds();
    for(const p of lines.features[0].geometry.coordinates) b.extend(p as [number,number]);
    const phone=matchMedia('(max-width:700px)').matches;
    map.fitBounds(b,{padding:phone?{top:95,bottom:155,left:42,right:42}:{top:110,bottom:150,left:panelOpen?(leftPanelContainer?.offsetWidth||285)+45:80,right:125},duration:0});
}
function fitServiceOnMap(stage:'activation'|'fit'|'owner-lost'='fit'){
    if(!map?.getCanvas&&stage!=='owner-lost')return false;
    const status=routeDetailsPanel.querySelector<HTMLElement>('[data-fit-service-status]');
    // A starting Street map cannot retain Fit over the pending renderer handoff.
    if(stage==='owner-lost'||(!(map instanceof SchematicMap)&&uiContainer.dataset.mapReady!=='true')){
        if(status){
            delete status.dataset.fitTracksHidden;
            status.textContent='Fit didn’t run during the map switch. Try again when the map is ready.';
        }
        return false;
    }
    if(stage==='activation')return true;
    if(status)delete status.dataset.fitTracksHidden;
    const geometry=serviceFitGeometry(lines.features,selectedLineId);
    const padding=serviceFitInsets(map.getCanvas().getBoundingClientRect(),panelOpen?leftPanelContainer.getBoundingClientRect():null);
    const noSpace='Not enough map space to fit the whole route. Close the inspector to explore, or resize or rotate the map and try again.';
    if(!geometry||!padding){
        if(status)status.textContent=!geometry?'There is no built track to fit.':noSpace;
        return;
    }
    const {bounds:region,points}=geometry;
    if(map instanceof SchematicMap){
        if(!map.fitRoutePath(points,padding,15,(region.north+region.south)*.5,selectedLineId)){
            if(status)status.textContent=noSpace;
            return;
        }
    }else{
        const bounds=new maplibregl.LngLatBounds([region.west,region.south],[region.east,region.north]);
        map.fitBounds(bounds,{padding,duration:0,retainPadding:false,maxZoom:15,bearing:map.getBearing?.(),pitch:map.getPitch?.()});
    }
    if(status){
        const tracksHidden=!tracksToggle?.checked;
        if(tracksHidden)status.dataset.fitTracksHidden='';
        status.textContent=tracksHidden?'Track lines are hidden. Enable Tracks in Layers to see them.':'';
    }
}
function setStarterPreview(show:boolean){
    if(!map?.getLayer('starter-preview-rail'))return;
    // Visibility only: this source is never passed to simulation, hit tests, exports or saves.
    for(const id of ['starter-preview-rail','starter-preview-stops']){
        map.setLayoutProperty(id,'visibility',show?'visible':'none');
    }
}
function renderCityLaunch(){
    const panel=document.createElement('section');panel.className='metro-city-card';
    const cityChoice=(id:'new-york'|'bangkok',name:string)=>id===ACTIVE_CITY
      ? '<span aria-current="location">'+name+'</span>'
      : '<a href="?city='+id+'">'+name+'</a>';
    panel.innerHTML='<small>METRO ATLAS · CITY NETWORKS</small><strong>'+CITY.name+'</strong>'+
      '<div class="metro-city-links">'+cityChoice('new-york','New York')+cityChoice('bangkok','Bangkok')+'</div>'+
      (NYC_MODE?'<p>Build the L corridor from 8 Av to Bedford Av. Real MTA stations and NYC commute data. Train service and individual trips are simulated.</p><p data-nyc-jobs role="status">Loading the New York commute sample…</p><a href="https://www.mta.info/developers" target="_blank" rel="noopener noreferrer">MTA source</a>':'');
    if(NYC_MODE){
        const price=document.createElement('small');price.textContent=formatCurrency(NYC_CORRIDOR_COST)+' MODELED BUILD COST';
        sixButton=document.createElement('button');
        sixButton.type='button';sixButton.className='demo-button';sixButton.hidden=true;
        sixButton.textContent='Add the 6 · '+formatCurrency(NYC_SIX_COST);
        sixButton.title='Grand Central to Brooklyn Bridge, with a 3-minute L transfer at Union Square';
        sixButton.onclick=addNewYorkSix;
        qButton=document.createElement('button');qButton.type='button';qButton.className='demo-button';qButton.hidden=true;
        qButton.textContent='Review the Q to Brooklyn';
        const reviewQ=qButton;
        const ownsQ=(event:Event)=>event.currentTarget===reviewQ&&qButton===reviewQ&&reviewQ.isConnected&&
            !reviewQ.hidden&&panelOpen&&leftPanelMode==='construction'&&constructionPanel.contains(reviewQ)&&
            !reviewQ.closest('[hidden],[inert]');
        let heldSpace:'idle'|'fresh'|'blocked'='idle';
        reviewQ.onclick=event=>{
            if(!event||!ownsQ(event)||qLoading)return;
            if(!qPack&&heldSpace==='fresh')heldSpace='blocked';
            void addNewYorkQ();
        };
        // Review and purchase need distinct deliberate activations. A key
        // held across the async boundary is not approval of the loaded price.
        reviewQ.onkeydown=event=>{
            if(!ownsQ(event)||(event.key!=='Enter'&&event.key!==' '))return;
            if(event.key===' '){
                if(qLoading||event.repeat&&heldSpace==='idle')heldSpace='blocked';
                else if(heldSpace==='idle')heldSpace='fresh';
            }
            if(qLoading||event.repeat)event.preventDefault();
        };
        reviewQ.onkeyup=event=>{
            if(event.key!==' ')return;
            const blocked=heldSpace==='blocked';
            heldSpace='idle';
            if(blocked&&ownsQ(event))event.preventDefault();
        };
        reviewQ.onblur=()=>{heldSpace='idle';};
        panel.append(price,demoButton,sixButton,qButton);
    }
    constructionPanel.append(panel);
}
function canStartBlueCorridor() {
    return !NYC_MODE && !RUSH_MODE && !ARL_MODE && !lines.features.length && !stations.features.length && mode==='none';
}

function startBlueCorridor():StarterResult {
    const fail=(message:string):StarterResult=>{blueCorridorError.textContent=message;return {built:false,message};};
    if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack))return fail(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);
    if (!map?.getSource('lines')) return fail('The map is not ready yet.');
    if (!canStartBlueCorridor()) return fail('This starter needs an empty Bangkok layout. Your existing layout was kept.');
    if(draftWriteGuard?.revisionStatus()==='conflict')return fail(BANGKOK_STARTER_SAVE_CONFLICT);
    blueCorridorError.textContent='';
    try {
        const saved=loadDraft(localStorage);
        if (saved&&(saved.savedAt>lastSavedTimestamp || saved.layout.lines.length || saved.layout.stations.length)) {
            return fail('A layout is already saved for this mode. Reload to restore it. It has not been replaced.');
        }
    } catch {
        return fail('The existing browser save could not be checked. It has not been replaced.');
    }
    if (BLUE_CORRIDOR_COST>simulationProgress.budget) {
        return fail('The current balance cannot fund the Blue Line starter.');
    }
    const layout=blueCorridorLayout();
    setPlaying(false);
    removePracticeSites();
    payForConstruction(BLUE_CORRIDOR_COST);
    const saved=loadScenario(layout);
    const bounds=new maplibregl.LngLatBounds();
    for (const point of layout.lines[0].geometry.coordinates) bounds.extend(point);
    const phone=matchMedia('(max-width:700px)').matches;
    map.fitBounds(bounds,{padding:phone?{top:126,bottom:220,left:28,right:28}:{top:105,bottom:120,left:100,right:90},
        maxZoom:13.25,duration:0});
    setPlaying(true);
    showStarterSaveReceipt(saved);
    return {built:true};
}

function dispatchAction(action:DispatchAction,exactLine?:Feature<LineString>){
    if(!map?.getSource('lines'))return;
    if(action==='run'||action==='pause'){setPlaying(action==='run');return;}
    if(action==='retry-bangkok-demand'){
        if(NYC_MODE||RUSH_MODE||ARL_MODE||ordinaryResetComplete||uiContainer.dataset.mapReady!=='true'||
            catchmentDemand.source!=='unavailable'||bangkokDemandRetry!==undefined)return;
        bangkokDemandRetry=++nextBangkokDemandRetry;
        simulationWorker.postMessage({type:'RETRY_BANGKOK_DEMAND',payload:{request:bangkokDemandRetry}});
        renderFirstService();
        return;
    }
    if(action==='inspect'){
        if(exactLine&&(!lines.features.includes(exactLine)||exactLine.id===undefined))return;
        setLeftPanelMode('route-details');
        const network={stations:stations.features,lines:[] as typeof lines.features};
        const served=exactLine??lines.features.find(line=>connectedTrackCount({...network,lines:[line]}));
        if(served?.id!==undefined)setSelectedLine(Number(served.id));
        document.querySelector<HTMLElement>('#map-inspector .map-dismiss')?.focus({preventScroll:true});
        return;
    }
    if(leftPanelMode!=='construction'||!panelOpen)setLeftPanelMode('construction');
    setMode(action==='stop'?'place-station':'draw-track');
}

function completeFirstManualTrack(line:Feature<LineString>){
    if(!dispatchGuide||CAREER_MODE||RUSH_MODE||ARL_MODE)return;
    const worker=simulationWorker;
    const read=()=>{
        if(worker!==simulationWorker||ordinaryResetComplete||line.id===undefined||
            line.properties.sharedWith!==undefined||!lines.features.includes(line))return null;
        const stops=serviceStopPattern(line).stationsOnLine.length;
        return stops>=2?{name:serviceName(line),stops,fleet:fleetSize(line.properties.fleet),
            interval:departureInterval(line.properties.interval)}:null;
    };
    const mapReady=()=>!!map?.getSource('lines')&&!!map.getLayer('lines-main');
    dispatchGuide.completeManualTrack({read,mapReady,inspect:()=>{
        if(mapReady()&&read()&&uiContainer.dataset.mapReady==='true'&&mode==='none')dispatchAction('inspect',line);
    }});
}

function ownsBangkokDemandPacket(request:unknown){
    return request===undefined?bangkokDemandRetry===undefined:
        !ordinaryResetComplete&&request===bangkokDemandRetry;
}
function syncBangkokDemandSource(source:'ready'|'unavailable',retry=false){
    if(NYC_MODE||RUSH_MODE||ARL_MODE||(!retry&&catchmentDemand.source===source))return;
    catchmentDemand={...catchmentDemand,source};
    delete catchmentDemand.readyCoverage;
    renderFirstService();
    if(panelOpen&&leftPanelMode==='route-details')renderRouteDetailsPanel();
}

function applyCatchmentObservation({stops,attempts,rail,source}:CatchmentObservation,revision:number){
    // A ready-pack message or a topology's cleared counters do not measure current stop access.
    const readyCoverage=!NYC_MODE&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE&&source==='ready'&&(stops===0||stops===1)?
        {revision,mappedStops:stops as 0|1}:undefined;
    catchmentDemand={stops,attempts,rail,source,...(readyCoverage?{readyCoverage}:{})};
}

function renderFirstService(topologyChanged=false) {
    if (!missionMarkup) return;
    if (demoButton) demoButton.hidden = !!(lines.features.length || stations.features.length);
    if(expressDemoButton)expressDemoButton.hidden=demoButton.hidden;
    if(demoButton&&!NYC_MODE&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE){
        const quote=document.getElementById('bangkok-demo-cost');
        if(quote)quote.hidden=demoButton.hidden;
    }
    if(blueCorridorCard)blueCorridorCard.hidden=!canStartBlueCorridor();
    const goal = serviceObjective({stations:stations.features,lines:lines.features},completedSessionTrips,isPlaying);
    if(topologyChanged&&mode==='delete')updateDrawingUIState(true);
    if(topologyChanged&&mode==='draw-track')clearTrackAnchorCue();
    const bangkokFirstService=goal.stage==='service'&&!NYC_MODE&&!RUSH_MODE&&!ARL_MODE;
    const bangkokDemand=bangkokFirstService?catchmentDemand:undefined;
    const atReadyCoverage=bangkokDemand?.source==='ready'?bangkokDemand.readyCoverage:undefined;
    const limited=atReadyCoverage&&atReadyCoverage.revision===simulationRevision?{mappedStops:atReadyCoverage.mappedStops}:undefined;
    const nycLimited=goal.stage==='service'&&NYC_MODE&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE&&nycDemandState==='ready'&&
        nycFirstServiceAccess?.revision===simulationRevision?{nycMaxStops:nycFirstServiceAccess.maxStops}:undefined;
    const passengerAccess=bangkokDemand?.source==='unavailable'?(bangkokDemandRetry===undefined?'bangkok':'bangkok-retrying'):
        limited??nycLimited??(NYC_MODE&&nycDemandState==='unavailable'&&goal.stage==='service');
    const signature = JSON.stringify([goal,isPlaying,uiContainer.dataset.mapReady,passengerAccess]);
    const step=firstDispatchStep(goal,isPlaying,passengerAccess);
    const connected=goal.stage!=='stations'&&goal.stage!=='track';
    if (signature === missionSignature) {
        if(topologyChanged)dispatchGuide?.update({step,progress:goal.percent,connected,stationCount:stations.features.length});
        return;
    }
    missionSignature = signature;
    missionMarkup.dataset.stage = goal.stage;
    dispatchGuide?.update({step,progress:goal.percent,connected,stationCount:stations.features.length});
    const control=missionMarkup.querySelector<HTMLButtonElement>('[data-first-step]')!;
    control.textContent=step.button;
    control.disabled=uiContainer.dataset.mapReady!=='true';
    if(step.action==='retry-bangkok-demand'&&step.pending)control.setAttribute('aria-disabled','true');
    else control.removeAttribute('aria-disabled');
    control.onclick=event=>{
        if(step.action==='retry-bangkok-demand'&&(step.pending||!panelOpen||leftPanelMode!=='construction'||
            missionMarkup.querySelector('[data-first-step]')!==control||control.disabled||!event?.isTrusted||event.currentTarget!==control||
            !visibleLayerControl(control)||getComputedStyle(control).visibility!=='visible'))return;
        const ownsRun=step.action==='run'&&!isPlaying&&!RUSH_MODE&&!ARL_MODE&&panelOpen&&leftPanelMode==='construction'&&
            event?.isTrusted&&event.detail===0&&event.currentTarget===control&&document.activeElement===control&&
            visibleLayerControl(control)&&getComputedStyle(control).visibility==='visible';
        const pause=ownsRun?pauseBtn:null;
        dispatchAction(step.action);
        if(!pause||!isPlaying||panelOpen||leftPanelMode!=='construction'||!leftPanelContainer.hidden||!leftPanelContainer.inert||
            visibleLayerControl(control)||pauseBtn!==pause)return;
        const active=document.activeElement;
        if((active===control||active===document.body||active===null)&&visibleLayerControl(pause)&&getComputedStyle(pause).visibility==='visible')
            pause.focus({preventScroll:true});
    };
    missionMarkup.querySelector('.mission-kicker').textContent = goal.stage === 'commuter' ? 'COMMUTER SERVICE'
        : goal.stage === 'complete' ? (CAREER_MODE?'SERVICE MILESTONE':'CHALLENGE COMPLETE') : 'FIRST SERVICE';
    missionMarkup.querySelector('.mission-title').textContent = passengerAccess?step.status:goal.title;
    missionMarkup.querySelector('.mission-detail').textContent = CAREER_MODE&&step.action==='retry-bangkok-demand'?
        'Running costs continue while the clock is running. New riders need mapped passenger data.':
        passengerAccess?step.detail:goal.detail;
    const progress = missionMarkup.querySelector('progress');
    progress.value = goal.percent;
    practiceButton.hidden = NYC_MODE || goal.stage === 'service' || goal.stage === 'commuter' || goal.stage === 'complete';
    if (practiceButton.hidden && practiceMarkers.length) removePracticeSites();
    if (mode === 'none') updateDrawingUIState();
}

function paintStationQueueHalos(previous:StationQueueCounts,next:StationQueueCounts){
    if(!map?.getSource('stations'))return;
    for(const id of new Set([...Object.keys(previous),...Object.keys(next)])){
        const size=next[id]??0;
        // Only hide this observation layer; selection and hover are not queues.
        if((previous[id]??0)!==size)map.setFeatureState({source:'stations',id},{queueSize:size});
    }
}
function replaceStationQueueObservation(next:StationQueueObservation|null){
    const previous=stationQueueObservation;
    stationQueueObservation=next;
    paintStationQueueHalos(previous?.counts??{},next?.counts??{});
}
function currentStationQueues(){
    return stationQueueObservation?.revision===simulationRevision?stationQueueObservation.counts:null;
}

function updateSimulationNetwork(persist = true, additive = false, removedStation?:number, fileImport=false, workerBuildAccepted=false,
    origin?:'express-edit', addedStation?:number):SaveOutcome {
    if(RUSH_MODE&&rushStarted&&!rushState.done&&persist){
        if(isPlaying)setPlaying(false);
        prepareRush(true);
        showErrorBanner('Network changed. The same Rush Hour cohort is ready to start again at 07:00.');
        return 'skipped';
    }
    estimateFare=emptyFareComparison();
    pendingFareReset=undefined;
    const mappedSource=!NYC_MODE&&!RUSH_MODE&&!ARL_MODE?catchmentDemand.source:"loading";
    catchmentDemand={stops:0,attempts:0,rail:0,source:mappedSource};
    const observeImportedLines=fileImport&&persist&&!additive&&!NYC_MODE&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE;
    simulationRevision++;
    if(observeImportedLines){
        // Do not display a prior route's history while this replacement is unconfirmed.
        pendingImportedLineRidership=simulationRevision;
        lineRidership=null;
    }
    pendingRetainedFare=removedStation!==undefined?{revision:simulationRevision,stationId:removedStation}:
        addedStation!==undefined?{revision:simulationRevision,stationId:addedStation,addition:true}:undefined;
    // A later fleet/timetable edit can reset fare samples without changing station access.
    pendingRetainedCatchment=!NYC_MODE?pendingRetainedFare:undefined;
    const joinedSave=workerBuildAccepted?storeLayout():undefined;
    replaceStationQueueObservation(null);
    if(!workerBuildAccepted){
        simulationWorker.postMessage({
            type: 'UPDATE_NETWORK',
            payload: {
                lines: lines.features,
                stations: stations.features,
                revision: simulationRevision,
                persist, additive,
                ...(removedStation===undefined?{}:{removedStation}),
                ...(addedStation===undefined?{}:{addedStation}),
                ...(observeImportedLines?{fileLayoutReplacement:true}:{}),
            }
        });
        if(origin==='express-edit'&&!CAREER_MODE&&!ARL_MODE&&!RUSH_MODE&&!additive&&!fileImport&&removedStation===undefined&&addedStation===undefined)
            pendingExpressMarkerReset={worker:simulationWorker,revision:simulationRevision};
    }
    invalidateTrip();
    const saved=joinedSave??(persist?storeLayout():'skipped');
    if(RUSH_MODE)renderRush();
    refreshTrackSpeeds();
    refreshSix();
    inspectorWatch='';watchInspector();
    if (selectedLineId !== null && !lines.features.some(line => line.id === selectedLineId)) setSelectedLine(null);
    const lostStationService=Boolean(stationService&&!stationServiceStop());
    if(lostStationService)clearStationService();
    if(leftPanelMode==='route-details'&&(panelOpen||lostStationService))renderRouteDetailsPanel();
    renderFirstService(true);
    return saved;
}

function renderBlueprintMemory(){
    if(!blueprintCard)return;
    const summary=blueprintMemory.summary;
    blueprintCard.hidden=!summary;
    if(!summary)return;
    const title=blueprintCard.querySelector('p')!;
    const note=`Unbuilt track paused · ${summary.points} point${summary.points===1?'':'s'}${summary.canRedo?' · redo available':''}`;
    if(title.textContent!==note)title.textContent=note;
}
function rushStationRestartHint(){
    return `Placing a new ${formatCurrency(STATION_BUILD_COST)} station restarts Rush Hour at 07:00.`;
}
const HIDDEN_STOP_LAYER_HINT=' Stations are hidden in Layers.';
function stationPlacementHint(includeRushRestart=true,stationsHidden=false){
    if(includeRushRestart&&RUSH_MODE&&rushStarted&&!rushState.done&&simulationWorker&&map?.getLayer('lines-main')&&
        simulationProgress.budget>=STATION_BUILD_COST&&lines.features.length+stations.features.length<1000)return rushStationRestartHint();
    const readyToConnect=stations.features.length>=2&&!lines.features.length;
    if(!RUSH_MODE&&!ARL_MODE){
        const price=formatCurrency(STATION_BUILD_COST);
        const ordinary=lines.features.length?`Tap to place a station (${price} in-game). Use Track to connect new stops.`:readyToConnect
            ? `Two stops are ready. Choose Track to connect them, or add a stop for ${price}.`
            : `Tap the map to place a station (${price} in-game).`;
        return ordinary+(stationsHidden&&simulationProgress.budget>=STATION_BUILD_COST&&
            lines.features.length+stations.features.length<1000?HIDDEN_STOP_LAYER_HINT:'');
    }
    return readyToConnect
        ? 'Two stops are ready. Choose Track to connect them, or keep adding stops.'
        : 'Tap a location on the map to place a station.';
}

function refreshStopLayerHint(){
    if(mode!=='place-station'||RUSH_MODE||ARL_MODE)return;
    const plain=stationPlacementHint(),next=stationPlacementHint(true,stationsToggle.checked===false);
    const hints=[modeHint,mapHint].filter(node=>node!=null);
    // A layer toggle describes the current view, not a new placement attempt.
    if(hints.some(node=>node.textContent!==plain&&node.textContent!==plain+HIDDEN_STOP_LAYER_HINT))return;
    for(const node of hints)if(node.textContent!==next)node.textContent=next;
}

function clearResolvedStationBudgetHint(budget:number){
    if(mode!=='place-station'||!mapHint)return;
    const refusal=mapHint.dataset.stationBudgetRefusal;
    if(refusal!==undefined){
        if(budget<STATION_BUILD_COST)return;
        delete mapHint.dataset.stationBudgetRefusal;
        const hint=stationPlacementHint(true,!RUSH_MODE&&!ARL_MODE&&stationsToggle?.checked===false);
        if(mapHint.textContent===refusal)mapHint.textContent=hint;
        if(modeHint?.textContent===refusal)modeHint.textContent=hint;
        return;
    }
    if(!RUSH_MODE)return;
    // The live bank can cross the price while Stop stays armed. Do not overwrite refusals.
    const ordinary=stationPlacementHint(false),warning=rushStationRestartHint(),hint=stationPlacementHint();
    for(const node of [mapHint,modeHint])if(node&&node.textContent!==hint&&(node.textContent===ordinary||node.textContent===warning))node.textContent=hint;
}

function updateDrawingUIState(removeHintOnly=false) {
    const ownsFinishReceipt=mapHint?.keepTrackFinishSave?.();
    const sandbox=!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE;
    const ordinaryRemove=sandbox
        ? 'Tap a track or station to remove it. This can restart trains and clear waiting and onboard riders.'
        : 'Tap an existing track or station to remove it.';
    const sharedNotice=ordinaryRemove+' Removing a track also removes any Express service that uses it.';
    const sharedTrack=mode==='delete'&&sandbox&&lines.features.some(line=>{
        const owner=line.properties?.sharedWith;
        return Number.isSafeInteger(owner)&&lines.features.some(parent=>parent.id===owner&&parent.properties?.id===owner&&!parent.properties.sharedWith);
    });
    const removeHint=sharedTrack?sharedNotice:ordinaryRemove;
    if(removeHintOnly){
        if(mode==='delete'&&sandbox)for(const node of [modeHint,mapHint]){
            // Refresh only our ordinary guidance, not a specific action or error already displayed.
            if(node&&node.textContent!==removeHint&&(node.textContent===ordinaryRemove||node.textContent===sharedNotice))node.textContent=removeHint;
        }
        return;
    }
    renderBlueprintMemory();
    if(finder)finder.trigger.disabled=!map?.getSource('stations')||mode!=='none';
    if (undoPointBtn) undoPointBtn.disabled = drawingLinePoints.length < 1;
    const handlePicker=document.querySelector<HTMLSelectElement>('[data-draft-handle]');
    if(handlePicker&&handlePicker.options.length!==drawingLinePoints.length+1){
        handlePicker.replaceChildren(new Option('Add point','-1'),...drawingLinePoints.map((_,i)=>new Option('Move handle '+(i+1),String(i))));
        handlePicker.value=String(moveDraftHandle);
    }
    const redoDraft=document.querySelector<HTMLButtonElement>('[data-draft-redo]');
    if(redoDraft)redoDraft.disabled=!draftRedo.length;
    if (finishLineBtn) finishLineBtn.disabled = drawingLinePoints.length < 2;
    if(quickUndo)quickUndo.disabled=drawingLinePoints.length<1;
    if(quickFinish)quickFinish.disabled=drawingLinePoints.length<2;
    if(mode==='draw-track')updateCostDisplay();
    if(blueCorridorCard)blueCorridorCard.hidden=!canStartBlueCorridor();
    if(!modeHint)return;
    const hints: Record<Mode, string> = {
        none: lines.features.length && stations.features.length >= 2
            ? 'Add another station to grow the network, or open Service to inspect a route.'
            : 'Start with two stations, then draw a track to link them.',
        'draw-track': '',
        'place-station': stationPlacementHint(true,mode==='place-station'&&!RUSH_MODE&&!ARL_MODE&&stationsToggle?.checked===false),
        delete: removeHint,
        'set-origin': 'Tap the map to set your starting point.',
        'set-destination': 'Tap the map to set your destination.'
    };
    if(mode!=='draw-track'){
        if(modeHint.textContent!==hints[mode])modeHint.textContent=hints[mode];
        const mapText=mode==='none'?(blueprintMemory.summary?'Unbuilt track paused. Open Build to resume.':RUSH_MODE?'Thon Buri → Sathon':lines.features.length?'Tap a station or line to inspect it':'Place a station to start building'):hints[mode];
        if(mapHint&&!ownsFinishReceipt&&mapHint.textContent!==mapText){
            delete mapHint.dataset.stationBudgetRefusal;
            mapHint.textContent=mapText;
        }
    }
    uiContainer.dataset.tool=mode;
    uiContainer.dataset.network=lines.features.length?'yes':'no';
    if(stations.features.length)uiContainer.dataset.hasStops='yes';else delete uiContainer.dataset.hasStops;
    uiContainer.querySelectorAll<HTMLButtonElement>('[data-dock-tool]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.dockTool===mode)));
    if(mapActions){
      mapActions.querySelectorAll<HTMLButtonElement>('[data-map-tool]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.mapTool===mode)));
      const scenario=mapActions.querySelector<HTMLElement>('[data-map-scenario]');
      if(scenario)scenario.hidden=NYC_MODE||RUSH_MODE||!!(lines.features.length||stations.features.length)||mode!=='none';
    }
}

// --- UI EVENT HANDLERS ---

let inspectorTelemetry:InspectorTelemetry|null=null,inspectorWatch='';
const atlasLabels={
    station:(id:string|number)=>String(stations.features.find(f=>String(f.id)===String(id))?.properties.name??'Station '+id),
    route:(id:string|number)=>{
        const line=lines.features.find(f=>String(f.id)===String(id));
        return line?{name:serviceName(line),badge:mappedRouteBadge(line)??String(line.id),color:String(line.properties.color??'#70869e')}:null;
    }
};
let selectedReadyQueue:{revision:number;at:number;lineId:number|string;count?:number;roster?:InspectorTelemetry['line'];rosterOwner?:Worker}|undefined;
function renderSelectedReadyQueue(){
    if(CAREER_MODE||RUSH_MODE||ARL_MODE||!panelOpen||leftPanelMode!=='route-details')return;
    const node=routeDetailsPanel?.querySelector<HTMLElement>('[data-service-ready]');
    if(!node)return;
    const own=selectedReadyQueue;
    const count=own?.revision===simulationRevision&&own.at===simulationProgress.simTime&&own.lineId===selectedLineId?own.count:undefined;
    const text=count===undefined?'—':formatNumber(count);
    if(node.textContent!==text)node.textContent=text;
}
function watchInspector(){
    if(!simulationWorker)return;
    const view=panelOpen?leftPanelMode:null;
    const payload=view==='station-details'?{stationId:selectedStationId}:view==='route-details'?{lineId:selectedLineId}:{};
    const key=JSON.stringify(payload);
    if(key===inspectorWatch)return;
    inspectorWatch=key;inspectorTelemetry=null;selectedReadyQueue=undefined;
    simulationWorker.postMessage({type:'WATCH_INSPECTOR',payload});
    if(panelOpen&&leftPanelMode==='station-details')renderLiveInspector();
    else if(panelOpen&&leftPanelMode==='route-details')renderSelectedReadyQueue();
}
function renderLiveInspector(){
    const at=inspectorTelemetry?.at??simulationProgress.simTime;
    const station=inspectorTelemetry?.station,line=inspectorTelemetry?.line;
    if(leftPanelMode==='station-details'&&stationDetailsPanel){
        const target=stationDetailsPanel.querySelector<HTMLElement>('[data-observed-station]');
        const current=station?.id===selectedStationId?station:null;
        stationQueueHeadline(stationDetailsPanel,current);
        const ended=ARL_MODE&&arlState.done?'Replay ended':RUSH_MODE&&rushState.done?'Rush Hour ended':undefined;
        if(target)stationLive(target,current,at,atlasLabels,ended);
    }else if(leftPanelMode==='route-details'){
        renderSelectedReadyQueue();
        const target=routeDetailsPanel?.querySelector<HTMLElement>('[data-observed-route]');
        const currentObservation=inspectorTelemetry?.revision===simulationRevision;
        if(target){
            const owned=selectedReadyQueue;
            const exactRoster=!!line&&owned?.roster===line&&owned.rosterOwner===simulationWorker&&owned.revision===simulationRevision&&
                owned.at===simulationProgress.simTime&&owned.lineId===selectedLineId;
            serviceLive(target,line?.id===selectedLineId?line:null,atlasLabels,
                ARL_MODE&&currentObservation,
                panelOpen&&currentObservation&&!ARL_MODE&&!RUSH_MODE&&!isPlaying,
                panelOpen&&currentObservation&&exactRoster);
            return target;
        }
    }
}
function draftOptionsOpen(){
    return mode==='draw-track'&&leftPanelMode==='construction'&&panelOpen;
}

function updateDraftOptionsToggle(){
    const open=draftOptionsOpen();
    mapActions?.querySelector('[data-map-options]')?.setAttribute('aria-expanded',String(open));
    const remove=document.querySelector<HTMLButtonElement>('[data-draft-remove-handle]');
    if(remove)remove.hidden=!open||!Number.isInteger(moveDraftHandle)||moveDraftHandle<=0||moveDraftHandle>=drawingLinePoints.length-1;
}

function showPanel(open:boolean,retainedJourney=false){
    const reveal=open&&!panelOpen;panelOpen=open;
    if(!open&&leftPanelMode==='demand-details'){
        if(!NYC_MODE)pendingBangkokDemand=null;
        eraseCohortOverlay();
    }
    if(reveal&&leftPanelContainer)leftPanelContainer.querySelector<HTMLElement>('.panel-content.active')?.scrollTo(0,0);
    if(leftPanelContainer){leftPanelContainer.hidden=!open;leftPanelContainer.inert=!open;}
    updateDraftOptionsToggle();
    watchInspector();updateRidershipVisibility();
    if(open&&matchMedia('(max-width:700px)').matches)closeMapLayers(false);
    if(uiContainer){
        uiContainer.dataset.panel=open?'open':'map';
        uiContainer.dataset.inspector=leftPanelMode;
        uiContainer.querySelector('#service-dock')?.setAttribute('aria-expanded',String(open&&leftPanelMode==='route-details'));
    }
    // A bare reopen (for example Done after a canceled pin pick) keeps the existing itinerary.
    if(reveal&&retainedJourney&&leftPanelMode==='journey-planner'&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE)updateJourneyAge();
    if(matchMedia('(min-width:1100px)').matches)requestAnimationFrame(()=>map?.resize?.());
    if(constructionBtn){
        constructionBtn.setAttribute('aria-expanded',String(open&&leftPanelMode==='construction'));
        plannerBtn.setAttribute('aria-expanded',String(open&&leftPanelMode==='journey-planner'));
        analyticsBtn.setAttribute('aria-expanded',String(open&&['route-details','station-details','demand-details'].includes(leftPanelMode)));
    }
}

function selectStationForInspection(id:Feature<Point>['id']|null){
    if(map?.getSource('stations')){
        if(selectedStationId!==null&&selectedStationId!==id)map.setFeatureState({source:'stations',id:selectedStationId},{selected:false});
        if(id!==null&&id!==undefined)map.setFeatureState({source:'stations',id},{selected:true});
    }
    selectedStationId=id??null;
}

function stationServiceStop(){
    return activeStationService(stationService,stations.features,selectedStationId,selectedLineId);
}

function clearStationService(keepStation=false){
    if(!stationService)return false;
    if(!keepStation&&selectedStationId===stationService.stationId)selectStationForInspection(null);
    stationService=null;
    delete uiContainer.dataset.stationDrilldown;
    return true;
}

function focusStationServiceReturn(){
    const back=routeDetailsPanel.querySelector<HTMLButtonElement>('[data-station-return]');
    if(!back)return;
    // The panel was hidden during the generic scroll reset; reveal the focus target now.
    routeDetailsPanel.scrollTop=0;
    back.focus({preventScroll:true});
}

function dismissInspector(){
    const inside=leftPanelContainer.contains(document.activeElement);
    const restoreOptions=inside&&draftOptionsOpen();
    const restore=inside&&stationService;
    showPanel(false);
    if(restoreOptions){
        mapActions.querySelector<HTMLButtonElement>('[data-map-options]')?.focus({preventScroll:true});
    }else if(restore){
        const dock=uiContainer.querySelector<HTMLButtonElement>('#service-dock');
        (dock&&visibleLayerControl(dock)?dock:map?.getCanvas())?.focus({preventScroll:true});
    }
}

function renderStationDetails(){
    if(!stationDetailsPanel)return;
    const station=stations.features.find(f=>f.id===selectedStationId);
    if(!station){
        if(leftPanelMode==='station-details')showPanel(false);
        return;
    }
    // Rebuild service membership on layout edits, not every simulation tick.
    const revision=simulationRevision;
    const sig=JSON.stringify([revision,station.id,station.properties.name]);
    if(sig!==stationSignature){
        const stopIndex=serviceStopIndex();
        const routes=lines.features.flatMap(line=>{
            const {stationsOnLine}=serviceStopPattern(line,stopIndex);
            return stationsOnLine.some(stop=>stop.id===station.id)?[{line,dispatchable:stationsOnLine.length>1}]:[];
        });
        // Only a mapped platform can have these published transfer links.
        const graph=NYC_MODE&&station.id!==undefined&&
            Object.values(NYC_PLATFORM).some(anchor=>samePlatformPoint(station.geometry.coordinates,anchor))?nycLayoutInterchanges():null;
        const walking=graph&&station.id!==undefined?graph.transfers(station.id):[];
        const badgesByPlatform=graph&&station.id!==undefined&&walking.length?
            [station.id,...walking.map(t=>t.to)].map(graph.badgesAtStop):[];
        const labels=[...new Set(badgesByPlatform.flat())].sort((a,b)=>['L','6','Q'].indexOf(a)-['L','6','Q'].indexOf(b));
        const transferTitle=labels.length>1&&badgesByPlatform.every(badges=>badges.length)?labels.join(' ↔ '):'Mapped platform link';
        const linked=walking.length?transferTitle+' · MTA minimum '+Math.min(...walking.map(t=>t.seconds))/60+' min':null;
        const transferByStation=walking.length?new Map(walking.map(link=>[link.to,link.seconds] as const)):undefined;
        // Keep genuine platform links discoverable before filling the nearby slots by distance.
        const nearby=stations.features.filter(x=>x.id!==station.id).map(x=>({
            x,m:turfDistance(station.geometry.coordinates,x.geometry.coordinates),
            transfer:x.id===undefined?undefined:transferByStation?.get(x.id),
        })).filter(x=>x.m<=900).sort((a,b)=>Number(b.transfer!==undefined)-Number(a.transfer!==undefined)||a.m-b.m).slice(0,4);
        stationSignature=sig;
        stationDetailsPanel.innerHTML=`<div class="station-summary">
          <div><h3 tabindex="-1" data-station-heading>${escapeHtml(station.properties.name)}</h3><small>${linked?escapeHtml(linked):routes.filter(route=>route.dispatchable).length>1?'Interchange':'Station'}</small></div>
          <p><strong data-station-queue hidden></strong> <small data-station-queue-label>Count pending</small></p></div>
          <div class="station-services">${routes.map(({line,dispatchable})=>{
            const color=/^#[a-f0-9]{6}$/i.test(line.properties.color??'')?line.properties.color:'#007B6B';
            const isExpress=!!line.properties.sharedWith;
            const name=dispatchable?serviceName(line):`Line ${line.id} · Track only, no trains`;
            const label=dispatchable?(isExpress?'Express':'Local'):'Track only';
            return `<button type="button" style="--service-color:${color}" data-station-service="${Number(line.id)}" aria-label="${escapeHtml(name)}"><b>${isExpress?'E'+Number(line.properties.sharedWith):(mappedRouteBadge(line)??'L'+Number(line.id))}</b>${label}</button>`;
          }).join('')||'<p class="mode-hint">No service yet</p>'}</div>
          <div data-observed-station class="ai-observed"></div><section class="ai-nearby"><h4>Nearby stations</h4>
          ${nearby.length?nearby.map(({x,m,transfer},i)=>`<button type="button" data-nearby-station="${i}"><span>${escapeHtml(x.properties.name)}<small>${transfer!==undefined?'MTA platform link · '+Math.round(transfer/60)+' min':Math.round(m)+' m straight-line'}</small></span><span aria-hidden="true">›</span></button>`).join(''):'<p class="mode-hint">No other station within 900 m.</p>'}</section>
          <button type="button" class="sf-plan">Plan a trip from here</button>`;
        stationDetailsPanel.querySelectorAll<HTMLButtonElement>('[data-nearby-station]').forEach(btn=>btn.onclick=event=>{
            const near=nearby[Number(btn.dataset.nearbyStation)]?.x;
            const renderer=map;
            if(near?.id===undefined||!renderer||ordinaryResetComplete||!panelOpen||leftPanelMode!=='station-details'||
                selectedStationId!==station.id||revision!==simulationRevision||!stations.features.includes(station)||
                !stations.features.includes(near)||!stationDetailsPanel.contains(btn)||!event?.isTrusted||event.currentTarget!==btn||
                !visibleLayerControl(btn)||getComputedStyle(btn).visibility!=='visible'||
                document.querySelector('dialog[open],.modal-backdrop[style*="flex"]'))return;
            // An installed Street style may not have its station source yet. Keep the
            // current model selection; renderer setup will paint it on the ready owner.
            if(!renderer.getSource('stations')&&(ARL_MODE||RUSH_MODE||renderer instanceof SchematicMap||
                !simulationWorker||!renderer.getCanvas().isConnected))return;
            const ownsFocus=event.detail===0&&document.activeElement===btn;
            selectStationForInspection(near.id);
            watchInspector();renderStationDetails();stationDetailsPanel.scrollTop=0;
            const active=document.activeElement;
            // The old Nearby button was destroyed by the station change. Do
            // not override any focus the user or another workspace now owns.
            if(!ownsFocus||btn.isConnected||(active!==document.body&&active!==null)||
                !panelOpen||leftPanelMode!=='station-details'||selectedStationId!==near.id)return;
            const heading=stationDetailsPanel.querySelector<HTMLElement>('[data-station-heading]');
            if(heading&&visibleLayerControl(heading)&&getComputedStyle(heading).visibility==='visible')
                heading.focus({preventScroll:true});
        });
        stationDetailsPanel.querySelector<HTMLButtonElement>('.sf-plan')!.onclick=()=>{
            clearJourney();
            journeyOrigin={type:'Point',coordinates:[...station.geometry.coordinates]};
            setLeftPanelMode('journey-planner');renderJourneyPlannerPanel();finder.open('destination');
        };
        stationDetailsPanel.querySelectorAll<HTMLButtonElement>('[data-station-service]').forEach(button=>button.onclick=event=>{
            if(!panelOpen||leftPanelMode!=='station-details'||!button.isConnected||!stationDetailsPanel.contains(button)||
                selectedStationId!==station.id||!stations.features.includes(station))return;
            const serviceId=Number(button.dataset.stationService);
            const line=lines.features.find(line=>line.id===serviceId);
            if(!line)return;
            const loading=!!map&&(!map.getLayer('lines-main')||!map.getSource('lines'));
            if(loading&&(!event?.isTrusted||event.currentTarget!==button||
                !visibleLayerControl(button)||getComputedStyle(button).visibility!=='visible'||
                document.querySelector('dialog[open],.modal-backdrop[style*="flex"]')||
                !serviceStopPattern(line).stationsOnLine.includes(station)))return;
            const context=stationServiceContext(station,serviceId);
            if(!context)return;
            stationService=context;
            uiContainer.dataset.stationDrilldown='true';
            setLeftPanelMode('route-details',true);
            // Like the mounted route chooser, this current control may update the model
            // while a replacement style has no rail source. Its ready owner paints later.
            if(loading){
                if(!panelOpen||(leftPanelMode as LeftPanelMode)!=='route-details'||stationService!==context||
                    selectedStationId!==station.id||!lines.features.includes(line))return;
                setSelectedLine(serviceId,true,'chooser');
                const active=document.activeElement;
                if(active!==button&&active!==document.body&&active!==null)return;
            }else setSelectedLine(serviceId,true);
            focusStationServiceReturn();
        });
    }
    watchInspector();renderLiveInspector();
}

function ownsCompactRemoveFocus(event:MouseEvent,source:HTMLButtonElement){
    return event.isTrusted&&event.detail===0&&event.currentTarget===source&&document.activeElement===source&&
        matchMedia('(max-width:700px)').matches&&visibleLayerControl(source)&&getComputedStyle(source).visibility==='visible';
}
function focusAfterRemoveControl(source:HTMLButtonElement,target:HTMLElement|null|undefined){
    const active=document.activeElement;
    if(active!==source&&active!==document.body&&active!==null)return;
    if(target&&visibleLayerControl(target)&&getComputedStyle(target).visibility==='visible')target.focus({preventScroll:true});
}
function renderMapActions(){
    mapActions=document.createElement('section');mapActions.className='map-actions';
    mapActions.innerHTML=`<div class="map-hint" id="map-track-status" data-map-hint role="status"></div>
      <div class="map-action-row" data-quick-tools>
        <a data-map-scenario href="?challenge=rush&map=simple">Rush Hour</a>
      </div>
      <div class="map-action-row" data-track-tools>
        <span data-map-price></span>
        <span class="map-shortcuts"><kbd>Enter</kbd> Finish <kbd>Esc</kbd> Cancel</span>
        <button type="button" data-map-options aria-controls="construction-options" aria-expanded="false">Options</button>
        <button type="button" data-map-undo>Undo</button><button type="button" data-map-finish>Finish</button>
        <button type="button" data-map-track-only aria-describedby="map-track-status" hidden disabled>Build track only</button>
      </div>
      <div class="map-action-row" data-exit-tools><button type="button" data-map-cancel>Done</button></div>`;
    mapHint=mapActions.querySelector('[data-map-hint]')!;
    mapPrice=mapActions.querySelector('[data-map-price]')!;
    quickFinish=mapActions.querySelector('[data-map-finish]')!;quickUndo=mapActions.querySelector('[data-map-undo]')!;
    quickFinish.onclick=handleFinishLineClick;quickUndo.onclick=handleUndoPointClick;
    const trackOnly=mapActions.querySelector<TrackOnlyButton>('[data-map-track-only]');
    if(trackOnly){
        mapHint.firstTrackCheckout={count:guidedTrackStopCount,render:renderTrackOnlyOffer};
        bindTrackOnlyCheckout(trackOnly);
    }
    if(CAREER_MODE)bindCareerTrackFinishKeys(quickFinish);
    mapActions.querySelector<HTMLButtonElement>('[data-map-options]')!.onclick=()=>{
        showPanel(true);
        const options=document.getElementById('construction-options');
        if(draftOptionsOpen()&&options){
            constructionPanel.scrollTop+=options.getBoundingClientRect().top-constructionPanel.getBoundingClientRect().top;
            options.focus({preventScroll:true});
        }
    };
    const done=mapActions.querySelector<HTMLButtonElement>('[data-map-cancel]')!;
    done.onclick=event=>{
        const owned=mode==='delete'&&leftPanelMode==='construction'&&ownsCompactRemoveFocus(event,done);
        const endpoint=mode==='set-origin'?'#set-origin-btn':mode==='set-destination'?'#set-dest-btn':null;
        const ownedJourney=endpoint!==null&&leftPanelMode==='journey-planner'&&!panelOpen&&event.isTrusted&&event.detail===0&&
            event.currentTarget===done&&document.activeElement===done&&visibleLayerControl(done)&&getComputedStyle(done).visibility==='visible';
        setMode('none');
        if(leftPanelMode==='journey-planner')showPanel(true,endpoint!==null);
        if(owned&&mode==='none'&&!panelOpen)focusAfterRemoveControl(done,uiContainer.querySelector<HTMLElement>('#ac-build'));
        if(ownedJourney&&mode==='none'&&panelOpen&&leftPanelMode==='journey-planner'){
            const active=document.activeElement;
            if(active!==done&&active!==document.body&&active!==null)return;
            const target=journeyPlannerPanel.querySelector<HTMLButtonElement>(endpoint);
            if(target&&visibleLayerControl(target)&&getComputedStyle(target).visibility==='visible')target.focus({preventScroll:true});
        }
    };
    mapActions.querySelectorAll<HTMLButtonElement>('[data-map-tool]').forEach(btn=>btn.onclick=()=>{
        if(!map?.getSource('lines'))return;
        const target=btn.dataset.mapTool as Mode;
        if(mode===target){setMode('none');return;}
        if(leftPanelMode!=='construction')setLeftPanelMode('construction');
        setMode(target);
    });
    uiContainer.appendChild(mapActions);
}

function openJourneyFromDock(){
    // Returning to the drawer must not leave an invisible map pick armed.
    if(map&&!ARL_MODE&&!RUSH_MODE&&!panelOpen&&leftPanelMode==='journey-planner'&&(mode==='set-origin'||mode==='set-destination')){
        setMode('none');showPanel(true,true);return;
    }
    setLeftPanelMode('journey-planner');
}

function setLeftPanelMode(newMode: LeftPanelMode, fromStation=false) {
    const cleared=!fromStation&&clearStationService(newMode==='station-details');
    if(leftPanelMode===newMode&&(newMode!=='construction'||mode==='draw-track')){
        showPanel(true);
        if(cleared&&newMode==='route-details')renderRouteDetailsPanel();
        if(newMode==='journey-planner')resumeTripView();
        return;
    }
    if(newMode!=='station-details'&&!fromStation)selectStationForInspection(null);
    const changedWorkspace=leftPanelMode!==newMode;
    if(leftPanelMode==='demand-details'&&newMode!=='demand-details'){
        if(!NYC_MODE)pendingBangkokDemand=null;
        eraseCohortOverlay();
    }
    if(leftPanelMode==='journey-planner'&&newMode!=='journey-planner'){tripRefreshFocus=null;hideTripMap();}
    leftPanelMode = newMode;
    
    constructionPanel.classList.toggle('active', leftPanelMode === 'construction');
    journeyPlannerPanel.classList.toggle('active', leftPanelMode === 'journey-planner');
    routeDetailsPanel.classList.toggle('active', leftPanelMode === 'route-details');
    demandDetailsPanel.classList.toggle('active', leftPanelMode === 'demand-details');
    stationDetailsPanel.classList.toggle('active',leftPanelMode==='station-details');
    showPanel(true);
    if(changedWorkspace)leftPanelContainer.querySelector<HTMLElement>('.panel-content.active')?.scrollTo(0,0);

    constructionBtn.classList.toggle('active', leftPanelMode === 'construction');
    constructionBtn.setAttribute('aria-pressed', String(leftPanelMode === 'construction'));
    plannerBtn.setAttribute('aria-pressed', String(leftPanelMode === 'journey-planner'));
    analyticsBtn.setAttribute('aria-pressed', String(leftPanelMode === 'route-details' || leftPanelMode === 'demand-details'));
    plannerBtn.classList.toggle('active', leftPanelMode === 'journey-planner');
    analyticsBtn.classList.toggle('active', leftPanelMode === 'route-details' || leftPanelMode === 'demand-details');

    // Inspection is not a discard action. Park unbuilt track and its edit history.
    setMode('none','workspace');
    
    // Leaving Service releases its selection even while the replacement style loads.
    if (newMode !== 'route-details') {
       setSelectedLine(null,false,'workspace');
    }
    if (newMode === 'route-details') renderRouteDetailsPanel();
    if(newMode==='station-details')renderStationDetails();
    if(newMode==='journey-planner')resumeTripView();
}

function setMode(newMode: Mode,intent:'workspace'|'resume'|'paid-track'|'normal'='normal') {
    if(RUSH_MODE&&rushResetErased)return;
    if (!map) return;
    if(ARL_MODE&&['place-station','draw-track','delete'].includes(newMode))return;
    if(newMode==='draw-track'&&intent!=='resume'&&blueprintMemory.summary){
        // Clicking a tool is not consent to spend or replace the paused alignment.
        if(leftPanelMode!=='construction')setLeftPanelMode('construction');
        else if(mode==='place-station'||mode==='delete')setMode('none','workspace');
        showPanel(true);renderBlueprintMemory();
        blueprintCard?.querySelector<HTMLButtonElement>('[data-blueprint-resume]')?.focus();
        return;
    }
    if(mode==='draw-track'&&newMode!=='draw-track'){
        const submission=CAREER_MODE&&pendingCareerTrack&&!pendingCareerTrack.parked&&ownsCareerTrackDraft(pendingCareerTrack.draft)
            ?pendingCareerTrack:undefined;
        if(intent==='workspace'||newMode!=='none'){
            if(blueprintMemory.suspend({points:drawingLinePoints,undo:draftUndo,redo:draftRedo,moveHandle:moveDraftHandle})&&submission)
                submission.parked=blueprintMemory.owner;
        }else{
            // A submitted payment is not cancelled by closing the draft.
            if(submission)return;
            if(intent!=='paid-track')blueprintMemory.discard();
        }
    }
    if(intent==='resume'){
        const submission=CAREER_MODE&&pendingCareerTrack?.parked&&pendingCareerTrack.parked===blueprintMemory.owner
            ?pendingCareerTrack:undefined;
        const draft=blueprintMemory.resume();
        if(!draft)return;
        drawingLinePoints=draft.points;draftUndo=draft.undo;draftRedo=draft.redo;moveDraftHandle=draft.moveHandle;
        if(submission){
            const sent=submission.draft;
            submission.parked=undefined;
            if(sent.method===buildMethod&&sent.height===elevation&&sent.tracks===trackCount)
                submission.draft=captureCareerTrackDraft();
        }
    }
    
    clearStationHover();

    if(mode!==newMode||intent==='resume')map.invalidateCapturedTap?.();
    mode = newMode;
    const decorative=practicePinsAreDecorative();
    for(const {button} of practiceMarkers)button.inert=decorative;
    if(mode==='draw-track')startNycConstructionSurvey();
    if(mode!=='none'&&!(mode==='draw-track'&&panelOpen&&leftPanelMode==='construction'&&matchMedia('(min-width:901px)').matches))showPanel(false);
    const cursorMap: { [key in Mode]?: string } = {
        'draw-track': 'crosshair',
        'place-station': 'crosshair',
        'delete': 'pointer',
        'set-origin': 'crosshair',
        'set-destination': 'crosshair',
    };
    map.getCanvas().style.cursor = cursorMap[mode] || '';
    
    // Construction Tools
    buildTrackBtn.classList.toggle('active', mode === 'draw-track');
    buildStationBtn.classList.toggle('active', mode === 'place-station');
    deleteBtn.classList.toggle('active', mode === 'delete');
    buildTrackBtn.setAttribute('aria-pressed', String(mode === 'draw-track'));
    buildStationBtn.setAttribute('aria-pressed', String(mode === 'place-station'));
    deleteBtn.setAttribute('aria-pressed', String(mode === 'delete'));
    document.getElementById('construction-options').style.display = mode === 'draw-track' ? 'flex' : 'none';
    updateDraftOptionsToggle();

    if(mode !== 'draw-track') {
        trackAnchorCue=undefined;
        drawingLinePoints = [];draftUndo=[];draftRedo=[];moveDraftHandle=-1;
        if(costDisplay)delete costDisplay.dataset.quoteTotal;
        updateDataSource('drawing-guide',{type:'FeatureCollection',features:[]});
        for(const source of ['drawing-line','blueprint-conflicts','blueprint-speeds','blueprint-armed-handle'])
            updateDataSource(source,{type:'FeatureCollection',features:[]});
    }
    updateDrawingUIState();
}

function setBuildToolFromInspector(source:HTMLButtonElement,target:'draw-track'|'place-station',event?:MouseEvent){
    const entering=mode!==target;
    const owned=entering&&!RUSH_MODE&&!ARL_MODE&&panelOpen&&leftPanelMode==='construction'&&
        event?.isTrusted&&event.detail===0&&event.currentTarget===source&&document.activeElement===source&&
        visibleLayerControl(source)&&getComputedStyle(source).visibility==='visible';
    setMode(entering?target:'none');
    if(!owned||mode!==target||panelOpen||leftPanelMode!=='construction'||!leftPanelContainer.hidden||!leftPanelContainer.inert||
        visibleLayerControl(source))return;
    const active=document.activeElement;
    if(active!==source&&active!==document.body&&active!==null)return;
    const dock=uiContainer.querySelector<HTMLButtonElement>('button[data-dock-tool="'+target+'"]');
    if(dock?.getAttribute('aria-pressed')==='true'&&visibleLayerControl(dock)&&getComputedStyle(dock).visibility==='visible')
        dock.focus({preventScroll:true});
}

function bindCareerTrackFinishKeys(button:HTMLButtonElement){
    if(!CAREER_MODE)return;
    button.onkeydown=event=>{
        if(event.key!=='Enter'&&event.key!==' ')return;
        if(event.key===' '){
            if(pendingCareerTrack||event.repeat&&!careerFinishSpace.has(button))careerFinishSpace.set(button,'blocked');
            else if(!careerFinishSpace.has(button))careerFinishSpace.set(button,'fresh');
        }
        if(event.repeat||pendingCareerTrack||careerFinishSpace.get(button)==='blocked')event.preventDefault();
    };
    button.onkeyup=event=>{
        if(event.key!==' ')return;
        const blocked=careerFinishSpace.get(button)==='blocked';
        careerFinishSpace.delete(button);
        if(blocked)event.preventDefault();
    };
    button.onblur=()=>{careerFinishSpace.delete(button);};
}

function handleFinishLineClick(event?:MouseEvent,trackOnly?:TrackOnlyOffer) {
    if(RUSH_MODE&&rushResetErased)return;
    if(CAREER_MODE&&pendingCareerStop){showErrorBanner(CAREER_STOP_PENDING);return;}
    if(CAREER_MODE&&pendingCareerTrack)return;
    if (drawingLinePoints.length < 2) return;
    const source=event?.currentTarget;
    const trackOnlyButton=trackOnly?source as TrackOnlyButton:null;
    const ownsTrackOnly=()=>!!trackOnly&&!!trackOnlyButton&&event?.isTrusted===true&&trackOnlyButton.isConnected&&
        !trackOnlyButton.hidden&&!trackOnlyButton.disabled&&trackOnlyButton.trackOnlyOffer===trackOnly&&
        document.querySelector(panelOpen?'[data-build-track-only]':'[data-map-track-only]')===trackOnlyButton&&
        visibleLayerControl(trackOnlyButton)&&getComputedStyle(trackOnlyButton).visibility==='visible'&&
        !document.querySelector('dialog[open],.modal-backdrop[style*="flex"],#network-layers.open:not([inert],[hidden])')&&
        currentTrackOnlyOffer(trackOnly);
    if(trackOnly?!ownsTrackOnly():source&&source!==quickFinish&&source!==finishLineBtn)return;
    if(trackLayoutAtLimit()){
        if(RUSH_MODE||ARL_MODE||mode!=='draw-track'){
            modeHint.textContent='Layout limit reached. Remove something before building.';
        }else{
            if(finishLineBtn)finishLineBtn.disabled=true;
            if(quickFinish)quickFinish.disabled=true;
            // A direct keyboard attempt still hits the same hard cap. Retain a rendered specific refusal.
            for(const hint of [modeHint,mapHint])if(hint&&!hint.textContent?.startsWith(TRACK_LAYOUT_CAP_HINT))
                hint.textContent=TRACK_LAYOUT_CAP_HINT;
        }
        return;
    }
    const scene=map,generation=mapGeneration,linesSource=scene?.getSource('lines');
    const checkoutReady=()=>!!scene&&!!linesSource&&scene===map&&generation===mapGeneration&&
        uiContainer.dataset.mapReady==='true'&&scene.getSource('lines')===linesSource&&typeof linesSource.setData==='function';
    const waitForMap=()=>{
        const message='The map isn’t ready. Your track draft is unchanged.';
        for(const hint of [modeHint,mapHint])if(hint&&hint.textContent!==message)hint.textContent=message;
    };
    // A Settings reload may leave Finish visible after retiring the map.
    // With no current map, setMode cannot consume the paid draft.
    if(!checkoutReady()){waitForMap();return;}
    const alignment=seekAlignment();
    constructionSurvey.set(alignment.coordinates);
    const review=placedQuote(alignment),q=review.quote;
    if(!review.ready){updateCostDisplay();return;}
    const cost=q.total;
    if (cost > simulationProgress.budget) { modeHint.textContent = 'This blueprint exceeds your budget. Shorten it or change the method.'; return; }
    if(!checkoutReady()){waitForMap();return;}
    const called=mapHint?.firstTrackCheckout?.count(alignment.coordinates)??null;
    if(trackOnly){
        if(!ownsTrackOnly()||called===null||called>=2||called!==trackOnly.count||
            trackOnly.alignment!==alignment||trackOnly.total!==cost){updateCostDisplay();return;}
        trackOnlyButton!.trackOnlyOffer=undefined;
    }else if(called!==null&&called<2){updateCostDisplay();return;}
    const focusedFinish=source===document.activeElement&&(!!trackOnlyButton||source===quickFinish||source===finishLineBtn);
    const finishView=mapHint?.isConnected&&mode==='draw-track'&&leftPanelMode==='construction'&&!panelOpen&&
        !CAREER_MODE&&!RUSH_MODE&&!ARL_MODE&&mapActions?.contains(mapHint)&&uiContainer.dataset.mapReady==='true'&&
        matchMedia('(max-width:700px)').matches
        ?{hint:mapHint,scene:map,linesSource:map?.getSource('lines'),revision:simulationRevision}:null;
    if(!CAREER_MODE)payForConstruction(cost);
    const newLine: Feature<LineString> = {
        type: 'Feature',
        geometry: {
            type: 'LineString',
            coordinates: alignment.coordinates,
        },
        properties: {
            id: nextLineId,
            color: ROUTE_COLORS[(nextLineId - 1) % ROUTE_COLORS.length],
            cost,
            elevation,
            buildMethod,
            trackCount,
            speedZones:alignment.curves.map(c=>({fromIndex:c.fromIndex,toIndex:c.toIndex,speedKph:c.speedKph})),
        },
        id: nextLineId,
    };
    if(CAREER_MODE){
        newLine.properties.id=newLine.id;
        requestCareerTrack(newLine,{scene,generation,source:linesSource},focusedFinish?source as HTMLButtonElement:undefined);
        return;
    }
    lines.features.push(newLine);
    updateDataSource('lines', lines);
    nextLineId++;
    
    const saved=updateSimulationNetwork(true,true);
    setMode('none');
    completeFirstManualTrack(newLine);
    if(finishView?.linesSource&&(saved==='unavailable'||saved==='updated-elsewhere'||saved==='too-large')){
        const {hint,scene,linesSource,revision}=finishView;
        const owns=()=>scene===map&&map?.getSource('lines')===linesSource&&simulationRevision===revision+1&&
            lines.features.at(-1)===newLine&&uiContainer.dataset.mapReady==='true'&&uiContainer.dataset.panel==='map'&&
            mode==='none'&&!panelOpen&&leftPanelMode==='construction'&&mapHint===hint&&hint.isConnected&&mapActions?.contains(hint);
        const normal='Tap a station or line to inspect it';
        if(owns()&&hint.textContent===normal){
            const status=draftStatus,guide=dispatchGuide;
            let message='';
            const retire=()=>{
                delete hint.keepTrackFinishSave;
                delete status.reflectTrackFinishSave;
                if(hint.dataset.finishSaveReceipt===message){
                    delete hint.dataset.finishSaveReceipt;
                    if(hint.textContent===message)hint.textContent=normal;
                }
                guide?.setTrackSaveDetail('');
            };
            const keep=()=>{
                if(owns()&&hint.textContent===message)return true;
                retire();
                return false;
            };
            const report=(result:'unavailable'|'updated-elsewhere'|'too-large')=>{
                const next=result==='updated-elsewhere'
                    ?'Track built here. Save changed elsewhere. Export layout before reloading.'
                    :result==='too-large'?'Track built. Layout too large to save. See Build for recovery.'
                    :'Track built, but couldn’t save it. See Build for recovery.';
                if(message===next)return;
                message=next;
                hint.dataset.finishSaveReceipt=message;
                hint.textContent=message;
                guide?.setTrackSaveDetail(message);
            };
            hint.keepTrackFinishSave=keep;
            status.reflectTrackFinishSave=result=>{
                if(!keep())return;
                if(result==='saved')retire();else report(result);
            };
            report(saved);
        }
    }
    // Keyboard activation can remove its own control. Keep canvas focus and
    // any deliberately moved focus, and never change focus after a blocked build.
    const focused=document.activeElement;
    if(focusedFinish&&(focused===source||focused===document.body||focused===null)){
        const dockTrack=uiContainer.querySelector<HTMLButtonElement>('button[data-dock-tool="draw-track"]');
        const targets=source===finishLineBtn?[buildTrackBtn,dockTrack]:[dockTrack,buildTrackBtn];
        pickLayerFocus(visibleLayerControl,...targets,map?.getCanvas?.())?.focus({preventScroll:true});
    }
}

function refreshDraftEditor(station?:Feature<Point>,point?:number[]){
    const source=station&&point&&stationsToggle?.checked===false?map?.getSource('blueprint-armed-handle'):undefined;
    trackAnchorCue=source&&station&&point?{source,station,point}:undefined;
    moveDraftHandle=-1;
    const picker=document.querySelector<HTMLSelectElement>('[data-draft-handle]');
    if(picker)picker.value='-1';
    const remove=document.querySelector<HTMLButtonElement>('[data-draft-remove-handle]');
    if(remove)remove.hidden=true;
    updateDataSource('drawing-guide',{type:'FeatureCollection',features:[]});
    updateDrawingUIState();
}
function handleUndoPointClick(){
    const before=draftUndo.pop();
    if(!before)return;
    if(mode==='draw-track')map?.invalidateCapturedTap?.();
    draftRedo.push(drawingLinePoints);drawingLinePoints=before;refreshDraftEditor();
}
function handleRedoPointClick(){
    const after=draftRedo.pop();if(!after)return;
    if(mode==='draw-track')map?.invalidateCapturedTap?.();
    draftUndo.push(drawingLinePoints);drawingLinePoints=after;refreshDraftEditor();
}
function handleCancelDrawClick() {
    setMode('none');
}

function updateRidershipVisibility(){
    for(const id of ['station-ridership-labels','station-ridership-circles']) if(map?.getLayer(id))
        map.setLayoutProperty(id,'visibility',panelOpen&&leftPanelMode==='route-details'&&selectedLineId!==null&&mapRidership?'visible':'none');
}
function refreshTrackSpeeds(){
    if(!map?.getSource('lines-speed')||!speedToggle?.checked)return;
    const features:Feature<LineString>[]=[];
    for(const l of lines.features){
        const coords=l.geometry.coordinates,end=coords.length-1;
        const zones=(Array.isArray(l.properties.speedZones)?l.properties.speedZones:[])
          .filter(z=>Number.isInteger(z.fromIndex)&&Number.isInteger(z.toIndex)&&z.fromIndex>=0&&z.toIndex<=end&&z.toIndex>z.fromIndex&&Number.isFinite(z.speedKph)&&z.speedKph>0);
        const splits=[...new Set([0,end,...zones.flatMap(z=>[z.fromIndex,z.toIndex])])].sort((a,b)=>a-b);
        for(let i=1;i<splits.length;i++){
            const start=splits[i-1],stop=splits[i];
            const kph=Math.min(3.6*SERVICE_SPEED,...zones.filter(z=>start>=z.fromIndex&&stop<=z.toIndex).map(z=>z.speedKph));
            const color=trackSpeedColor(kph);
            features.push({type:'Feature',id:`${l.id}:${i}`,geometry:{type:'LineString',coordinates:coords.slice(start,stop+1)},
                properties:{color,speedKph:kph,lineId:l.id,...(l.properties.sharedWith?{sharedWith:l.properties.sharedWith}:{})}});
        }
    }
    updateDataSource('lines-speed',{type:'FeatureCollection',features});
}
function renderTrackLegend(){
    if(!trackLegend)return;
    const speed=speedToggle?.checked&&tracksToggle?.checked,depth=depthToggle?.checked&&tracksToggle?.checked;
    trackLegend.hidden=!(speed||depth);
    if(speed||!depth)trackLegend.removeAttribute('aria-describedby');
    if(speed){
        trackLegend.innerHTML='<strong>Modeled track limits</strong>'+
          TRACK_SPEED_BANDS.map(({color,label})=>`<div><i style="--ai-category:${color}"></i>${escapeHtml(label)}</div>`).join('');
    }else if(depth){
        trackLegend.innerHTML='<strong>Built rail elevation</strong>'+
          TRACK_ELEVATION_BANDS.map(({label,color})=>`<div><i style="--ai-category:${color}"></i>${label}</div>`).join('')+
          '<small>Modeled heights. Zero may be a default.</small>'+
          '<span id="track-elevation-description" hidden>Relative to local ground in the game. Bundled at-ground values can be defaults, not measurements.</span>';
        trackLegend.setAttribute('aria-describedby','track-elevation-description');
    }
}
function handleLayerToggle(refreshSpeeds = true) {
    if (!map?.getLayer('lines-main')) return;
    const showDepth = depthToggle.checked,showSpeed=!!speedToggle?.checked;

    map.setLayoutProperty('lines-main', 'visibility', tracksToggle.checked && !showDepth && !showSpeed ? 'visible' : 'none');
    map.setLayoutProperty('lines-glow', 'visibility', tracksToggle.checked && !showDepth && !showSpeed ? 'visible' : 'none');
    map.setLayoutProperty('lines-depth', 'visibility', tracksToggle.checked && showDepth ? 'visible' : 'none');
    
    map.setLayoutProperty('stations-points', 'visibility', stationsToggle.checked ? 'visible' : 'none');
    map.setLayoutProperty('station-selected','visibility',stationsToggle.checked?'visible':'none');
    if(map.getLayer('station-names'))map.setLayoutProperty('station-names','visibility',stationsToggle.checked?'visible':'none');
    map.setLayoutProperty('stations-halo', 'visibility', stationsToggle.checked ? 'visible' : 'none');
    map.setLayoutProperty('station-queues', 'visibility', stationsToggle.checked ? 'visible' : 'none');
    const showSpeedOverlay=tracksToggle.checked&&showSpeed;
    if(map.getLayer('lines-speed'))map.setLayoutProperty('lines-speed','visibility',showSpeedOverlay?'visible':'none');
    if(map.getLayer('blueprint-speed-dots'))map.setPaintProperty?.('blueprint-speed-dots','circle-color',
        showSpeedOverlay?['coalesce',['get','modeledColor'],DRAFT_EDIT_SPEED_DOT]:DRAFT_EDIT_SPEED_DOT);
    if(refreshSpeeds)refreshTrackSpeeds();
    renderTrackLegend();
    updateRidershipVisibility();

    if(tracksToggle.checked){
        const status=routeDetailsPanel?.querySelector<HTMLElement>('[data-fit-service-status][data-fit-tracks-hidden]');
        if(status){delete status.dataset.fitTracksHidden;status.textContent='';}
    }

    map.setLayoutProperty('trains-layer', 'visibility', trainsToggle.checked ? 'visible' : 'none');
    map.setLayoutProperty('demand-bubbles', 'visibility', demandToggle.checked && !cohortOverlayActive ? 'visible' : 'none');
    map.setLayoutProperty('mapped-buildings','visibility',buildingsToggle.checked?'visible':'none');
}

function addPlaybackControls(hud:HTMLElement){
    if(RUSH_MODE)return;
    const control=document.createElement('div');
    control.className='playback-control';
    control.innerHTML=`<button type="button" class="playback-trigger" aria-label="Simulation speed: 1×" aria-expanded="false" aria-controls="playback-options" id="playback-trigger">1×</button>
      <div class="playback-options" id="playback-options" role="group" aria-label="Simulation playback speed" hidden>
        <div class="playback-caption"><strong>Game speed</strong><small>Game time per real second</small></div>
        ${PLAYBACK_SPEEDS.map(pace=>`<button type="button" class="playback-option" data-pace="${pace}" aria-pressed="${pace===1}">
            <strong>${pace}× <span>${pace===1?'Normal':pace===2?'Fast':'Very fast'}</span></strong><small>~${gameMinutesPerRealSecond(pace)} min</small>
        </button>`).join('')}
      </div>`;
    hud.appendChild(control);
    const trigger=control.querySelector<HTMLButtonElement>('.playback-trigger')!;
    const options=control.querySelector<HTMLElement>('.playback-options')!;
    const buttons=[...options.querySelectorAll<HTMLButtonElement>('.playback-option')];
    const close=(focus=false)=>{
        options.hidden=true;trigger.setAttribute('aria-expanded','false');
        if(focus)trigger.focus();
    };
    trigger.onclick=()=>{
        if(!options.hidden){close(true);return;}
        options.hidden=false;trigger.setAttribute('aria-expanded','true');
        options.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({preventScroll:true});
    };
    for(const button of buttons)button.onclick=()=>{
        const next=PLAYBACK_SPEEDS.find(pace=>String(pace)===button.dataset.pace);
        if(next===undefined)return;
        playbackPace=next;trigger.textContent=next+'×';
        trigger.setAttribute('aria-label','Simulation speed: '+next+'×');
        for(const b of buttons)b.setAttribute('aria-pressed',String(b===button));
        simulationWorker.postMessage({type:'SET_SPEED',payload:{speed:next}});
        updateProgressDisplay();close(true);
    };
    control.addEventListener('keydown',event=>{
        if(event.key==='Escape'&&!options.hidden){event.stopPropagation();close(true);}
    });
    document.addEventListener('pointerdown',event=>{
        if(!options.hidden&&!control.contains(event.target as Node))close();
    });
    control.addEventListener('focusout',event=>{
        if(!options.hidden&&event.relatedTarget&&!control.contains(event.relatedTarget as Node))close();
    });
}

function setPlaying(play: boolean,arlStart?:{event:MouseEvent|KeyboardEvent;control:HTMLButtonElement}) {
    if(RUSH_MODE&&rushResetErased)return;
    if (play && ((RUSH_MODE&&rushState.done)||(ARL_MODE&&arlState.done))) return;
    if (play && !connectedTrackCount({lines:lines.features,stations:stations.features})) {
        setLeftPanelMode('construction');
        if(modeHint){
            const instruction=stations.features.length<2?
                'Use Stop to place two stations, then connect them with Track. Press Run when ready.':
                'Use Track to connect two stations, then press Run.';
            const shortcut=!lines.features.length&&!stations.features.length&&demoButton&&!demoButton.disabled&&
                visibleLayerControl(demoButton)&&getComputedStyle(demoButton).visibility==='visible'?demoButton.textContent?.trim():null;
            modeHint.textContent=instruction+(shortcut?' Or choose '+shortcut+'.':'');
            // Bring the guidance back into view without changing Run or map focus.
            if(!RUSH_MODE&&!ARL_MODE&&constructionPanel.scrollTop>0)constructionPanel.scrollTo(0,0);
        }
        return;
    }
    if(play&&RUSH_MODE&&!rushStarted){
        rushStarted=true;
        const line=rushChallengeLine(lines.features);
        rushPlan=line?.id!==undefined?{lineId:line.id,fleet:fleetSize(line.properties.fleet),interval:departureInterval(line.properties.interval),opening:rushCapitalBudget,network:rushNetworkKey(currentLayout())}:undefined;
        if(rushPlan&&!rushBaseline)rushFirstStudy=previewRushSetup(rushPlan);
    }
    const arlOpening=ARL_MODE&&play&&!isPlaying?pendingArlOpeningCamera:null;
    if(arlOpening)pendingArlOpeningCamera=null;
    const ownsArlOpening=arlOpening&&panelOpen&&leftPanelMode==='construction'&&mode==='none'&&
        selectedStationId===null&&selectedLineId===null&&simulationProgress.simTime===ARL_START;
    if(ARL_MODE&&play&&!isPlaying&&earlyArlRun===undefined){
        earlyArlRun=null;
        const route=lines.features[0];
        if(arlStart?.event.isTrusted&&arlStart.event.currentTarget===arlStart.control&&
            visibleLayerControl(arlStart.control)&&getComputedStyle(arlStart.control).visibility==='visible'&&
            !map&&!arlMapOpened&&!ordinaryResetComplete&&uiContainer.dataset.mapReady==='false'&&
            !pendingMapView&&matchMedia('(max-width:700px)').matches&&panelOpen&&leftPanelMode==='construction'&&mode==='none'&&
            simulationProgress.simTime===ARL_START&&selectedStationId===null&&selectedLineId===null&&
            simulationWorker&&route&&lines.features.length===1&&stations.features.length===8&&
            !document.querySelector('dialog[open],.modal-backdrop[style*="flex"],#network-layers.open:not([inert],[hidden])'))
            earlyArlRun={generation:mapGeneration,worker:simulationWorker,revision:simulationRevision,route,stops:stations.features};
    }else if(ARL_MODE&&!play&&earlyArlRun)earlyArlRun=null;
    if(ARL_MODE&&play)arlHudPauseHandoff=false;
    isPlaying = play;
    const keepReplayOpen=ARL_MODE&&panelOpen&&leftPanelMode==='construction'&&matchMedia('(min-width:701px)').matches;
    if(play&&!keepReplayOpen&&!(panelOpen&&leftPanelMode==='route-details'&&!RUSH_MODE&&matchMedia('(min-width:1100px)').matches))showPanel(false);
    else if(RUSH_MODE&&!rushState.done&&leftPanelMode==='construction')showPanel(true);
    if(ownsArlOpening)revealArlOpeningAfterRun(arlOpening);
    renderFirstService();
    renderRush();
    renderArl();
    if (leftPanelMode === 'route-details') renderRouteDetailsPanel();
    playBtn.style.display = isPlaying ? 'none' : 'block';
    pauseBtn.style.display = isPlaying ? 'block' : 'none';
    
    if (isPlaying) {
        simulationWorker.postMessage({ type: 'START' });
    } else {
        simulationWorker.postMessage({ type: 'PAUSE' });
    }
}

function setPlayingFromHud(play:boolean,event:MouseEvent|KeyboardEvent){
    const from=play?playBtn:pauseBtn,to=play?pauseBtn:playBtn;
    // Keep owned keyboard focus on the visible playback control in compact historical replay.
    const compactReplay=ARL_MODE&&!arlState.done&&event.isTrusted&&event.detail===0&&
        matchMedia('(max-width:700px)').matches;
    const rushKeyboard=RUSH_MODE&&!rushState.done&&event.isTrusted&&event.detail===0;
    const handoff=event.currentTarget===from&&document.activeElement===from&&
        (RUSH_MODE?rushKeyboard&&visibleLayerControl(from)&&getComputedStyle(from).visibility==='visible':!ARL_MODE||compactReplay);
    const wasPlaying=isPlaying;
    setPlaying(play,ARL_MODE&&play?{event,control:from}:undefined);
    if(!handoff||isPlaying===wasPlaying||from.style.display!=='none')return;
    const active=document.activeElement;
    // The browser may already have blurred the hidden button; respect any other focus.
    if((active===from||active===document.body||active===null)&&visibleLayerControl(to)&&getComputedStyle(to).visibility==='visible'){
        to.focus({preventScroll:true});
        if(compactReplay&&!play)arlHudPauseHandoff=document.activeElement===to;
    }
}

function handleHudPlaybackKey(event:KeyboardEvent){
    if(RUSH_MODE||ARL_MODE||!event.isTrusted||event.defaultPrevented||event.repeat||event.isComposing||
        event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.key.toLowerCase()!=='r'||
        !map?.getSource('lines')||document.querySelector('dialog[open],.modal-backdrop[style*="flex"]'))return;
    const control=isPlaying?pauseBtn:playBtn;
    if(event.currentTarget!==control||document.activeElement!==control||!visibleLayerControl(control)||
        getComputedStyle(control).visibility!=='visible')return;
    event.preventDefault();
    setPlayingFromHud(!isPlaying,event);
}

// --- ANALYTICS & JOURNEY PLANNER ---

function setSelectedLine(lineId: number | string | null, fromStation=false, whileLoading?:'workspace'|'chooser') {
    const canPaint=!!map?.getLayer('lines-main')&&!!map.getSource('lines');
    if(!canPaint){
        const leaving=whileLoading==='workspace'&&lineId===null;
        const choosing=whileLoading==='chooser'&&(lineId===null||lines.features.some(line=>line.id===lineId));
        if(!leaving&&!choosing)return;
    }
    if(!fromStation)clearStationService();
    if (canPaint&&selectedLineId !== null) {
        map.setFeatureState({ source: 'lines', id: selectedLineId }, { selected: false });
    }
    if (selectedLineId !== lineId) { fleetChangeMessage = ''; mapQueueSignature = ''; pendingFittedService=null; }
    selectedLineId = lineId;watchInspector();
    if (selectedLineId !== null) {
        if(canPaint)map.setFeatureState({ source: 'lines', id: selectedLineId }, { selected: true });
        renderRouteDetailsPanel();
        updateRidershipVisibility();
    } else {
        updateRidershipVisibility();
        if (leftPanelMode === 'route-details') renderRouteDetailsPanel();
    }
}

let driveResult:DriveRoute|null|undefined;
let drivePending=false;
let driveVisible=false;
let fullWalk:WalkJourney|null|undefined;
let fullWalkPending=false;
let fullWalkVisible=false;
// Ground comparisons depend on the ordered city pins, not the rail clock or service revision.
let groundPair:string|undefined;
let groundRequest=0,roadRequest:number|undefined,walkRequest:number|undefined;
function groundComparisonPair(){
    return journeyOrigin&&journeyDestination
        ?JSON.stringify([ACTIVE_CITY,journeyOrigin.coordinates,journeyDestination.coordinates]):undefined;
}
function syncGroundComparisonPair(){
    const pair=groundComparisonPair();
    if(pair===groundPair)return;
    clearDrive();
    groundPair=pair;
}
function mapFullWalk(){
    const path=fullWalk?.state==='routed'?fullWalk.coords:[];
    updateDataSource('journey-full-walk',{type:'FeatureCollection',features:fullWalkVisible&&path.length>1?
        [{type:'Feature',geometry:{type:'LineString',coordinates:path},properties:{}}]:[]});
}
function requestFullWalk(){
    syncGroundComparisonPair();
    if(!journeyOrigin||!journeyDestination||fullWalkPending)return;
    fullWalkPending=true;walkRequest=++groundRequest;
    simulationWorker.postMessage({type:'PLAN_FULL_WALK',payload:{request:walkRequest,
        origin:journeyOrigin.coordinates,destination:journeyDestination.coordinates,...(fullWalk===null?{retryGraph:true}:{})}});
    renderJourneyPlannerPanel();
}

function clearDrive(){
    groundPair=undefined;roadRequest=undefined;walkRequest=undefined;
    driveResult=undefined;drivePending=false;driveVisible=false;
    fullWalk=undefined;fullWalkPending=false;fullWalkVisible=false;mapFullWalk();
    updateDataSource('journey-road',{type:'FeatureCollection',features:[]});
}
function mapDrivingRoute(){
    const path=driveResult?.state==='routed'?driveResult.coords:[];
    updateDataSource('journey-road',{type:'FeatureCollection',features:driveVisible&&path.length>1?
        [{type:'Feature',geometry:{type:'LineString',coordinates:path},properties:{}}]:[]});
}
function requestDrive(){
    syncGroundComparisonPair();
    if(!journeyOrigin||!journeyDestination||drivePending)return;
    drivePending=true;roadRequest=++groundRequest;
    simulationWorker.postMessage({type:'PLAN_DRIVE',payload:{request:roadRequest,
        origin:journeyOrigin.coordinates,destination:journeyDestination.coordinates,...(driveResult===null?{retryGraph:true}:{})}});
    renderJourneyPlannerPanel();
}
type JourneyGraph='drive'|'walk';
function journeyComparisonButton(mode:JourneyGraph){
    return journeyPlannerPanel.querySelector<HTMLButtonElement>(mode==='drive'?'[data-compare-driving]':'[data-compare-walk]');
}
function focusedJourneyComparison(){
    const active=document.activeElement;
    for(const mode of ['drive','walk'] as const){
        const button=journeyComparisonButton(mode);
        if(!button||active!==button)continue;
        // A new pair can already expose a road button while rail is pending.
        // Do not transfer focus from the previous pair's comparison to it.
        if(mode==='walk'||groundPair!==undefined&&button.dataset.journeyRoadPair===groundPair&&
            groundPair===groundComparisonPair())return mode;
    }
    return undefined;
}
function renderJourneyGraphReply(mode:JourneyGraph,retrying:boolean,wasPending:boolean){
    if(leftPanelMode!=='journey-planner')return;
    const before=document.activeElement, ownsComparison=focusedJourneyComparison()===mode;
    const scope=journeyPlannerPanel;
    const siblingSelector=mode==='drive'?'[data-toggle-fullwalk]':'[data-toggle-driving]';
    const currentPair=groundPair;
    const sibling=panelOpen&&currentPair!==undefined&&currentPair===groundComparisonPair()?
        scope.querySelector<HTMLButtonElement>(siblingSelector):null;
    const siblingOwner=sibling&&sibling===before&&visibleLayerControl(sibling)&&getComputedStyle(sibling).visibility==='visible'?
        {node:sibling,pair:currentPair,result:mode==='drive'?fullWalk:driveResult,shown:mode==='drive'?fullWalkVisible:driveVisible}:null;
    const firstEndpoint=!retrying&&wasPending&&panelOpen&&groundPair!==undefined&&before?[
        '#set-origin-btn','#set-dest-btn','[data-pick-station="origin"]','[data-pick-station="destination"]',
    ].find(key=>{
        const node=journeyPlannerPanel.querySelector<HTMLButtonElement>(key);
        return node&&node===before&&visibleLayerControl(node)&&getComputedStyle(node).visibility==='visible';
    }):undefined;
    const pair=firstEndpoint?groundPair:undefined,revision=firstEndpoint?dispatchRevision:undefined;
    const endpoint=retrying&&panelOpen&&before?['#set-origin-btn','#set-dest-btn'].find(selector=>
        journeyPlannerPanel.querySelector(selector)===before):undefined;
    const handoff=panelOpen&&(ownsComparison||!retrying&&(!before||before===document.body));
    renderJourneyPlannerPanel();
    const active=document.activeElement;
    // A sibling result replaced the still-valid toggle, not the player's
    // selection. Keep that action only if nothing else took focus.
    if(siblingOwner&&siblingOwner.node.isConnected===false&&(!active||active===document.body)&&
        panelOpen&&leftPanelMode==='journey-planner'&&scope===journeyPlannerPanel&&
        groundPair===siblingOwner.pair&&groundComparisonPair()===siblingOwner.pair&&
        siblingOwner.result===(mode==='drive'?fullWalk:driveResult)&&siblingOwner.shown===(mode==='drive'?fullWalkVisible:driveVisible)){
        const replacement=scope.querySelector<HTMLButtonElement>(siblingSelector);
        if(replacement&&visibleLayerControl(replacement)&&getComputedStyle(replacement).visibility==='visible')
            replacement.focus({preventScroll:true});
        return;
    }
    if(firstEndpoint&&pair!==undefined&&before?.isConnected===false&&(!active||active===document.body)&&
        panelOpen&&leftPanelMode==='journey-planner'&&groundPair===pair&&groundComparisonPair()===pair&&dispatchRevision===revision){
        // This first comparison redraw must not take focus from the player's newer endpoint action.
        const target=journeyPlannerPanel.querySelector<HTMLButtonElement>(firstEndpoint);
        if(target&&visibleLayerControl(target)&&getComputedStyle(target).visibility==='visible')
            target.focus({preventScroll:true});
        return;
    }
    if(endpoint&&before?.isConnected===false&&(!active||active===document.body||!active.isConnected)){
        // An in-panel keyboard move during Retry still owns this exact endpoint.
        journeyPlannerPanel.querySelector<HTMLButtonElement>(endpoint)?.focus({preventScroll:true});
        return;
    }
    if(!handoff)return;
    if(active&&active!==document.body&&active.isConnected&&!(ownsComparison&&focusedJourneyComparison()===mode))return;
    const toggle=journeyPlannerPanel.querySelector<HTMLButtonElement>(mode==='drive'?'[data-toggle-driving]':'[data-toggle-fullwalk]');
    const note=ownsComparison&&wasPending?
        journeyPlannerPanel.querySelector<HTMLElement>('[data-graph-result-note="'+mode+'"]'):null;
    const target=toggle??(ownsComparison?journeyComparisonButton(mode)??note:null);
    if(target&&target!==active)target.focus({preventScroll:true});
}
function renderJourneyRailReply(){
    const before=document.activeElement;
    const open=panelOpen&&leftPanelMode==='journey-planner';
    const endpoint=open&&before?[
        '#set-origin-btn','#set-dest-btn','[data-pick-station="origin"]','[data-pick-station="destination"]',
    ].find(key=>{
        const node=journeyPlannerPanel.querySelector<HTMLButtonElement>(key);
        return node&&node===before&&visibleLayerControl(node)&&getComputedStyle(node).visibility==='visible';
    }):undefined;
    const pair=endpoint||open&&groundPair!==undefined&&before?groundComparisonPair():undefined;
    const ownsGroundFocus=open&&groundPair!==undefined&&groundPair===pair&&before;
    const selector=ownsGroundFocus?[
        '[data-toggle-driving]','[data-toggle-fullwalk]',
        '[data-graph-result-note="drive"]','[data-graph-result-note="walk"]',
    ].find(key=>journeyPlannerPanel.querySelector(key)===before):undefined;
    renderJourneyPlannerPanel();
    const active=document.activeElement;
    if(endpoint&&pair!==undefined&&before?.isConnected===false&&(!active||active===document.body)&&
        panelOpen&&leftPanelMode==='journey-planner'&&groundComparisonPair()===pair){
        // A rail result redraws the sheet, but not the endpoint action the player is on.
        const target=journeyPlannerPanel.querySelector<HTMLButtonElement>(endpoint);
        if(target&&visibleLayerControl(target)&&getComputedStyle(target).visibility==='visible')
            target.focus({preventScroll:true});
        return;
    }
    if(selector&&before?.isConnected===false&&(!active||active===document.body||!active.isConnected))
        journeyPlannerPanel.querySelector<HTMLElement>(selector)?.focus({preventScroll:true});
}
function hideTripMap(){
    pendingJourneyMap=null;
    for(const source of ['journey-points','journey-walk','journey-route','journey-road','journey-full-walk'])
        updateDataSource(source,{type:'FeatureCollection',features:[]});
}
function clearJourney() {
    clearDrive();
    journeyOrigin = null;
    journeyDestination = null;
    journeyResult = null;
    tripNeedsRefresh=false;tripChecking=false;tripAutoRetry=true;tripRefreshFocus=null;
    journeyRequest++;
    hideTripMap();
    if(leftPanelMode==='journey-planner')renderJourneyPlannerPanel();
}

function planJourney(retry=false,refreshing=false) {
    syncGroundComparisonPair();
    if (!journeyOrigin || !journeyDestination) return;
    if(!retry){tripAutoRetry=true;tripRefreshFocus=null;}
    journeyResult=null;tripChecking=true;tripNeedsRefresh=refreshing;
    updateDataSource('journey-walk',{type:'FeatureCollection',features:[]});
    updateDataSource('journey-route',{type:'FeatureCollection',features:[]});
    simulationWorker.postMessage({
        type: 'PLAN_JOURNEY',
        payload: {
            origin: journeyOrigin.coordinates,
            destination: journeyDestination.coordinates,
            request: ++journeyRequest,dispatchRevision,
        }
    });
}
function invalidateTrip(){
    dispatchRevision++;
    if(!journeyOrigin||!journeyDestination)return;
    journeyRequest++;journeyResult=null;tripChecking=false;tripNeedsRefresh=true;
    if(leftPanelMode==='journey-planner'&&panelOpen)resumeTripView();
    else{hideTripMap();renderJourneyPlannerPanel();}
}
function updateJourneyAge(){
    if(leftPanelMode!=='journey-planner'||!journeyResult?.route||!panelOpen)return;
    const content=journeyPlannerPanel.querySelector<HTMLElement>('[data-journey-age]');
    const shown=journeyResult.route.legs.map(leg=>leg.forecastBoarding??leg.scheduledBoarding)
        .find(clock=>typeof clock==='number'&&Number.isFinite(clock)&&clock>=0);
    const now=simulationProgress.simTime;
    const age=elapsedEstimate(now,journeyResult.plannedAt,shown);
    const cutoff=RUSH_MODE?RUSH_END:ARL_MODE?ARL_DRAIN_END:null;
    const note=!age&&cutoff!==null&&!isPlaying&&!tripChecking&&!tripNeedsRefresh&&journeyOrigin&&journeyDestination&&
        journeyEstimateOverCutoff(journeyResult,{request:journeyRequest,dispatchRevision},now,cutoff)
        ? `This estimate extends past the ${formatBoardingClock(cutoff).slice(0,5)} ${RUSH_MODE?'Rush Hour':'historical replay'} cutoff.`:'';
    const text=age||note;
    if(content&&content.textContent!==text)content.textContent=text;
}
function resumeTripView(recheckFocus?:HTMLButtonElement){
    if(tripNeedsRefresh&&!tripChecking){
        planJourney(false,true);
        if(recheckFocus&&tripChecking&&document.activeElement===recheckFocus)tripRefreshFocus={node:recheckFocus};
    }
    mapCurrentJourneyPaths();
    renderJourneyPlannerPanel();
}
function mapCurrentJourneyPaths(){
    if(journeyResult?.route)showJourneyOnMap(journeyResult.route,journeyResult.walkAccess??[]);
    // Road and walking comparisons can be valid even if rail was unavailable.
    mapDrivingRoute();mapFullWalk();
}
function mapJourneyPoints(){
    const features=[];
    if(journeyOrigin)features.push({type:'Feature',geometry:journeyOrigin,properties:{type:'origin'}});
    if(journeyDestination)features.push({type:'Feature',geometry:journeyDestination,properties:{type:'destination'}});
    updateDataSource('journey-points',{type:'FeatureCollection',features});
}

function hasVisibleJourneyAlternative(){
    if(!journeyResult||!journeyOrigin||!journeyDestination||tripChecking||tripNeedsRefresh)return false;
    const hasPath=(result:DriveRoute|WalkJourney|null|undefined)=>{
        const points=result?.state==='routed'?result.coords:[];
        return points.length>1&&points.some(([lng,lat])=>lng!==points[0][0]||lat!==points[0][1]);
    };
    return (driveVisible&&!drivePending&&hasPath(driveResult))||
        (fullWalkVisible&&!fullWalkPending&&hasPath(fullWalk));
}

type JourneyFocusMap=SchematicMap&{focusJourney:()=>boolean};
function canFitSchematicJourney(value:unknown):value is JourneyFocusMap{
    return value instanceof SchematicMap&&'focusJourney' in value&&typeof value.focusJourney==='function';
}
function syncJourneyFitCapability(){
    const fit=journeyPlannerPanel?.querySelector<HTMLButtonElement>('.journey-map-controls .sf-fit');
    if(!fit)return;
    const alternative=fit.dataset.journeyFitAlternative!==undefined;
    if(canFitSchematicJourney(map)&&(!alternative||hasVisibleJourneyAlternative())){
        fit.dataset.compactFit='true';
        if(alternative)fit.hidden=false;
    }else{
        const willHide=alternative?!fit.hidden:fit.dataset.compactFit==='true'&&matchMedia('(max-width:1099px)').matches;
        if(willHide&&panelOpen&&leftPanelMode==='journey-planner'&&document.activeElement===fit){
            const fallback=alternative?'[data-toggle-driving][aria-pressed="true"],[data-toggle-fullwalk][aria-pressed="true"]':'.journey-map-controls .trip-refresh-button';
            journeyPlannerPanel.querySelector<HTMLButtonElement>(fallback)?.focus({preventScroll:true});
        }
        delete fit.dataset.compactFit;
        if(alternative){
            fit.hidden=true;
            const status=journeyPlannerPanel.querySelector('[data-journey-fit-state]');
            if(status)status.textContent='';
        }
    }
}
function fitJourney(){
    const route=journeyResult?.route;
    if(!map?.getSource('lines'))return;
    if(canFitSchematicJourney(map)){
        if(!route&&!hasVisibleJourneyAlternative())return;
        const fitted=map.focusJourney();
        const status=journeyPlannerPanel.querySelector('[data-journey-fit-state]');
        if(status)status.textContent=fitted?'':'Not enough map is visible to fit this trip. Close the inspector or zoom out.';
        return;
    }
    if(!route||!matchMedia('(min-width:1100px)').matches)return;
    const coords=route.legs.flatMap(leg=>leg.coords).concat(
        (journeyResult.walkAccess??[]).flatMap(w=>w.coords),
        journeyOrigin?[journeyOrigin.coordinates]:[],journeyDestination?[journeyDestination.coordinates]:[]);
    if(!coords.length)return;
    const b=new maplibregl.LngLatBounds();
    for(const p of coords)b.extend([p[0],p[1]]);
    const left=Math.ceil(leftPanelContainer.getBoundingClientRect().right+48);
    map.fitBounds(b,{padding:{top:110,bottom:112,left,right:100},duration:0,retainPadding:false,maxZoom:15});
}

function showJourneyOnMap(route:JourneyRoute,walks:WalkJourney[]){
    const valid=(coords:number[][])=>coords.length>=2;
    const line=(coords:number[][],properties:Record<string,unknown>):Feature<LineString>=>({type:'Feature',geometry:{type:'LineString',coordinates:coords},properties});
    updateDataSource('journey-route',{type:'FeatureCollection',features:route.legs.filter(l=>valid(l.coords)).map(l=>{
        const color=lines.features.find(f=>f.id===l.lineId)?.properties.color;
        return line(l.coords,{color:typeof color==='string'&&/^#[a-f0-9]{6}$/i.test(color)?color:'#397979'});
    })});
    updateDataSource('journey-walk',{type:'FeatureCollection',features:walks.filter(w=>w.state==='routed'&&valid(w.coords)).map(w=>line(w.coords,{}))});
}

function clearStationHover(){
    if(hoveredStationId===null)return;
    const id=hoveredStationId;
    hoveredStationId=null;
    if(map?.getSource('stations'))map.setFeatureState({source:'stations',id},{hover:false});
}

function nearestBuildStation(point: {x: number; y: number},nearby?:{count:number}) {
    let nearest: Feature<Point> | undefined;
    const limit = (matchMedia('(pointer: coarse)').matches ? 25 : SNAP_THRESHOLD) ** 2;
    let distance=limit;
    for (const station of stations.features) {
        const projected = map.project(station.geometry.coordinates);
        const square = (point.x - projected.x) ** 2 + (point.y - projected.y) ** 2;
        if(nearby&&square<=limit)nearby.count++;
        if (square <= distance) { distance = square; nearest = station; }
    }
    return nearest;
}

function removableMapHit(point:any):{source:'lines'|'stations';id:number}|undefined {
    const hitLayers=[
        ...(tracksToggle?.checked?['lines-main','lines-depth','lines-speed']:[]),
        ...(stationsToggle?.checked?['stations-points']:[]),
    ].filter(id=>map.getLayer(id));
    if(!hitLayers.length)return;
    const features=map.queryRenderedFeatures(point,{layers:hitLayers});
    const safeRail=(hit:{source:'lines';id:number})=>{
        if(typeof map.expressRibbonRemovalIntent!=='function')return hit;
        const intent=map.expressRibbonRemovalIntent(features,lines.features);
        return intent===false?undefined:intent===undefined?hit:{source:'lines' as const,id:intent};
    };
    let sharedHit:{source:'lines';id:number}|undefined;
    for(const feature of features){
        if(feature.source==='stations'){
            const stop=stations.features.find(s=>s.properties.id===feature.properties?.id);
            if(stop)return {source:'stations',id:stop.properties.id};
            continue;
        }
        if(feature.source!=='lines'&&feature.source!=='lines-speed')continue;
        // A Speed hit is a derived segment, not a separate deletable feature.
        const id=feature.source==='lines-speed'?feature.properties?.lineId:feature.properties?.id;
        const line=lines.features.find(l=>l.properties.id===id);
        if(!line)continue;
        const hit={source:'lines' as const,id:line.properties.id};
        if(!line.properties.sharedWith){
            // Only Simple exposes the painted platform core. Prefer that
            // visible target to overlapping rail, never the station touch halo.
            if(stationsToggle?.checked&&typeof map.renderedStationCoreAt==='function'){
                const id=map.renderedStationCoreAt(point);
                if(id!==undefined&&stations.features.some(s=>s.properties.id===id))return {source:'stations',id};
            }
            return safeRail(hit);
        }
        sharedHit??=hit;
    }
    return sharedHit?safeRail(sharedHit):undefined;
}

type InspectMapHit={source:'stations'}|{source:'lines';id:number|string};
function inspectMapHit(point:{x:number;y:number},includeStations=false,hoverOwner?:unknown):InspectMapHit|undefined {
    const layers=[
        ...(tracksToggle?.checked?['lines-main','lines-depth','lines-speed']:[]),
        ...(includeStations&&stationsToggle?.checked?['stations-points']:[]),
    ].filter(id=>map.getLayer(id));
    if(!layers.length)return;
    const features=includeStations&&hoverOwner===map&&typeof map.queryInspectionHover==='function'?
        map.queryInspectionHover(point,{layers}):map.queryRenderedFeatures(point,{layers});
    for(const feature of features){
        if(includeStations&&feature.source==='stations')return {source:'stations'};
        if(feature.source!=='lines'&&feature.source!=='lines-speed')continue;
        // A speed ribbon is drawn for its owning route, not a separate service.
        const id=feature.source==='lines-speed'?feature.properties?.lineId:feature.id??feature.properties?.id;
        if(id!==undefined&&lines.features.some(f=>f.id===id))return {source:'lines',id};
    }
}

function onMapMouseMove(e: any) {
    if (!map?.getLayer('lines-main')) return;
    if (mode==='delete') {
        map.getCanvas().style.cursor = removableMapHit(e.point) ? 'pointer' : '';
        return;
    }
    if (mode==='none') {
        map.getCanvas().style.cursor = inspectMapHit(e.point,true,e.inspectionHoverOwner) ? 'pointer' : '';
        return;
    }
    if (mode !== 'draw-track') return;

    const canvas = map.getCanvas();
    if(moveDraftHandle<0&&drawingLinePoints.length>=500){
        // There is no append target to guide; Move still uses its existing snap feedback.
        clearStationHover();
        if(canvas.style.cursor==='pointer')canvas.style.cursor='crosshair';
        return;
    }
    const nearest = nearestBuildStation(e.point);
    let snappedPoint = [e.lngLat.lng, e.lngLat.lat];
    
    const nextHover = nearest?.id ?? null;
    if (hoveredStationId !== nextHover) clearStationHover();

    if (nearest) {
        snappedPoint = nearest.geometry.coordinates.slice();
        hoveredStationId = nextHover;
        if (nextHover !== null) {
            const station = {source:'stations',id:nextHover};
            // Consult the live renderer, not just the remembered id after a style swap.
            if (map.getFeatureState?.(station)?.hover !== true) map.setFeatureState(station,{hover:true});
        }
        canvas.style.cursor = 'pointer';
    } else {
        canvas.style.cursor = 'crosshair';
    }

    if (drawingLinePoints.length > 0 && moveDraftHandle < 0) {
        const currentPoints = [drawingLinePoints.at(-1)!,snappedPoint];
        const source = map.getSource('drawing-guide');
        let data: Feature<LineString> | undefined;
        // Read only the active, locally owned guide. Clears and style replacement
        // go through the real source, so no cached intent can suppress a new guide.
        try { data = source?.data ?? source?.serialize?.()?.data; } catch {}
        if (data?.type === 'Feature' && data.geometry?.type === 'LineString') {
            const points = data.geometry.coordinates;
            if (Array.isArray(points) && points.length === 2 && points.every((p,i)=>
                Array.isArray(p) && p.length === 2 && p[0]===currentPoints[i][0] && p[1]===currentPoints[i][1])) return;
        }
        updateDataSource('drawing-guide', {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: currentPoints }
        });
        // Hover shows a guide only. The price next to Finish always matches the placed vertices.
    }
}


function onMapClick(e: any) {
    if(RUSH_MODE&&rushResetErased)return;
    pendingDemandTap=null;
    if (!map?.getLayer('lines-main')) return;
    const clickedPoint = [e.lngLat.lng, e.lngLat.lat];

    if(mode==='none'&&e.stationCaption){
        const wanted=e.stationCaption;
        if(e.captionOwner!==map||!stationsToggle?.checked)return;
        const layer=map.getLayer('stations-points');
        if(!layer||layer.layout?.visibility==='none')return;
        const stop=stations.features.find(s=>s===wanted.feature&&s.id===wanted.id&&String(s.properties.name)===wanted.name&&
            s.geometry.coordinates[0]===wanted.lng&&s.geometry.coordinates[1]===wanted.lat);
        // A named caption is an exact choice; a stale caption must not fall through to another stop.
        if(stop?.id!==undefined){selectStationForInspection(stop.id);setLeftPanelMode('station-details');renderStationDetails();}
        return;
    }

    if (mode === 'set-origin') {
        journeyOrigin = { type: 'Point', coordinates: clickedPoint };
        setMode('none');
        planJourney();
        renderJourneyPlannerPanel();
        showPanel(true);
        return;
    }
    if (mode === 'set-destination') {
        journeyDestination = { type: 'Point', coordinates: clickedPoint };
        setMode('none');
        planJourney();
        renderJourneyPlannerPanel();
        showPanel(true);
        return;
    }

    if(mode==='none'){
        const nearby=stationsToggle?.checked&&typeof map.renderedStationCoreAt==='function'?{count:0}:undefined;
        let stop=stationsToggle?.checked?nearestBuildStation(e.point,nearby):undefined;
        // When transfer snaps overlap, prefer the actual platform only if its painted core is unambiguous.
        // An exterior click or overlapping cores keep the existing closest anchor.
        if(nearby&&(!stop||nearby.count>1)){
            const id=map.renderedStationCoreAt(e.point,!!stop);
            if(id!==undefined)stop=stations.features.find(s=>s.id===id)??stop;
        }
        if(stop?.id!==undefined){
            selectStationForInspection(stop.id);
            setLeftPanelMode('station-details');renderStationDetails();return;
        }
        const rail=inspectMapHit(e.point);
        if(rail?.source==='lines'){
            setLeftPanelMode('route-details');
            setSelectedLine(rail.id);
            return;
        }

        if (demandToggle.checked) {
            const demandFeatures = map.queryRenderedFeatures(e.point, { layers: ['demand-bubbles'] });
            const sampleCoords=demandFeatures[0]?.geometry?.coordinates;
            const tap={owner:map,source:map.getSource('demand-grid'),workspace:leftPanelMode,open:panelOpen,
                station:selectedStationId,line:selectedLineId};
            pendingDemandTap=tap;
            // A genuine new Demand tap supersedes the open card before its own deferred request.
            if(!NYC_MODE)pendingBangkokDemand=null;
            // Let the tap's synthesized click finish, but don't let an old
            // tap open Demand over a newer tap, tool or workspace.
            requestAnimationFrame(()=>{
                if(pendingDemandTap!==tap)return;
                pendingDemandTap=null;
                if(map!==tap.owner||map.getSource('demand-grid')!==tap.source||mode!=='none'||!demandToggle.checked||
                    leftPanelMode!==tap.workspace||panelOpen!==tap.open||selectedStationId!==tap.station||selectedLineId!==tap.line)return;
                // A newer dialog or compact Layers can take input without changing the left workspace.
                if(document.querySelector('dialog[open],.modal-backdrop[style*="flex"]')||
                    matchMedia('(max-width:700px)').matches&&document.querySelector('#network-layers.open:not([inert],[hidden])'))return;
                setLeftPanelMode('demand-details');
                selectedDemandPointCoords=clickedPoint;
                if(NYC_MODE){
                    demandDetailsPanel.innerHTML='<h3>Travel demand</h3><p class="mode-hint" role="status">Finding the nearest Census home area…</p>';
                    requestCohort(sampleCoords??clickedPoint);
                }else{
                    const request=++bangkokDemandSequence;
                    pendingBangkokDemand={request,revision:simulationRevision,worker:simulationWorker,scene:tap.owner,
                        source:tap.source,panel:demandDetailsPanel,point:clickedPoint};
                    simulationWorker.postMessage({type:'GET_DEMAND_DETAILS',payload:{coords:clickedPoint,sampleCoords,request}});
                }

            });
            return;
        }
        if(panelOpen)showPanel(false);
    }

    if (mode === 'draw-track') {
        const snappedStation = nearestBuildStation(e.point);
        const finalPoint = snappedStation?.geometry.coordinates.slice() ?? clickedPoint;

        const previous = drawingLinePoints.at(-1),move=moveDraftHandle;
        if(move<0&&previous&&turfDistance(previous,finalPoint)<1)return;
        if(move<0&&drawingLinePoints.length>=500)return; // The current map status already explains the limit.
        const old=move>=0?drawingLinePoints[move]:undefined;
        if(old&&old[0]===finalPoint[0]&&old[1]===finalPoint[1]){
            // An unchanged one-shot Move is not a new edit or a reason to discard Redo.
            refreshDraftEditor();return;
        }
        try{
            const next=editTrackDraft(drawingLinePoints,move<0?{kind:'append',point:finalPoint}:{kind:'move',index:move,point:finalPoint});
            draftUndo.push(drawingLinePoints);if(draftUndo.length>32)draftUndo.shift();
            draftRedo=[];drawingLinePoints=next;
            refreshDraftEditor(snappedStation,next[move<0?next.length-1:move]);
        }catch{modeHint.textContent='That point could not be placed on the blueprint.';}
    } else if (mode === 'place-station') {
        if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack))return;
        if(lines.features.length+stations.features.length>=1000){
            const message='Layout limit reached. Remove something before placing a station.';
            if(RUSH_MODE||ARL_MODE||modeHint.textContent!==message)modeHint.textContent=message;
            if(!RUSH_MODE&&!ARL_MODE&&mapHint){
                delete mapHint.dataset.stationBudgetRefusal;
                if(mapHint.textContent!==message)mapHint.textContent=message;
            }
            return;
        }
        if (stations.features.some(station => turfDistance(station.geometry.coordinates, clickedPoint) < 4)) {
            const message='There is already a station here.';
            if(modeHint.textContent!==message)modeHint.textContent=message;
            if(mapHint){
                delete mapHint.dataset.stationBudgetRefusal;
                if(mapHint.textContent!==message)mapHint.textContent=message;
            }
            return;
        }
        if (!CAREER_MODE&&STATION_BUILD_COST > simulationProgress.budget) {
            const gap=STATION_BUILD_COST-simulationProgress.budget;
            const short=gap<.005?'Less than $0.01 short.':`${formatLedger(gap)} short.`;
            const message=`Station costs ${formatCurrency(STATION_BUILD_COST)}. ${short}`;
            modeHint.textContent=message;
            if(mapHint){
                mapHint.dataset.stationBudgetRefusal=message;
                if(mapHint.textContent!==message)mapHint.textContent=message;
            }
            return;
        }
        const newStation: Feature<Point> = {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: clickedPoint },
            properties: { id: nextStationId, name: `Station ${nextStationId}`, cost: STATION_BUILD_COST },
            id: nextStationId,
        };
        if(CAREER_MODE){requestCareerStop(newStation);return;}
        payForConstruction(STATION_BUILD_COST);
        stations.features.push(newStation);
        updateDataSource('stations', stations);
        nextStationId++;
        updateSimulationNetwork(true,true,undefined,false,false,undefined,!RUSH_MODE&&!ARL_MODE?newStation.properties.id:undefined);
        updateDrawingUIState();
    } else if (mode === 'delete') {
        if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack)){showErrorBanner(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);return;}
        const hit=removableMapHit(e.point);
        if(!hit)return;
        const {source:sourceName,id:featureId}=hit;

        if (sourceName === 'lines') {
            lines.features = lines.features.filter(f => f.properties.id !== featureId && f.properties.sharedWith!==featureId);
            updateDataSource('lines', lines);
        } else if (sourceName === 'stations') {
            stations.features = stations.features.filter(f => f.properties.id !== featureId);
            updateDataSource('stations', stations);
            if(typeof featureId==='number'&&!RUSH_MODE&&!ARL_MODE&&!CAREER_MODE){
                updateSimulationNetwork(true,false,featureId);
                return;
            }
        }
        updateSimulationNetwork();
    }
}

function requestCareerStop(station:Feature<Point>){
    if(ordinaryResetComplete||pendingCareerStop||pendingCareerTrack||!simulationWorker)return;
    const owner=simulationWorker,request=++careerStopRequest,baseRevision=simulationRevision;
    pendingCareerStop={owner,request,baseRevision,station};
    try{
        owner.postMessage({type:'BUILD_CAREER_STOP',payload:{request,baseRevision,station,
            lines:lines.features,stations:stations.features}});
    }catch{
        pendingCareerStop=undefined;
        showErrorBanner('Could not check construction funds. No station was placed.');
        return;
    }
    if(modeHint)modeHint.textContent=CAREER_STOP_PENDING;
    if(mapHint){delete mapHint.dataset.stationBudgetRefusal;mapHint.textContent=CAREER_STOP_PENDING;}
}

function captureCareerTrackDraft():CareerTrackDraft{
    return {points:drawingLinePoints,undo:[...draftUndo],redo:[...draftRedo],move:moveDraftHandle,
        method:buildMethod,height:elevation,tracks:trackCount};
}
function ownsCareerTrackDraft(d:CareerTrackDraft){
    return mode==='draw-track'&&d.points===drawingLinePoints&&d.move===moveDraftHandle&&
        d.method===buildMethod&&d.height===elevation&&d.tracks===trackCount&&
        draftUndo.length===d.undo.length&&draftUndo.every((p,i)=>p===d.undo[i])&&
        draftRedo.length===d.redo.length&&draftRedo.every((p,i)=>p===d.redo[i]);
}
function requestCareerTrack(line:Feature<LineString>,paint:PendingCareerTrack['paint'],focus?:HTMLButtonElement){
    if(ordinaryResetComplete||suppressSave||!simulationWorker||pendingCareerTrack||mode!=='draw-track')return;
    if(draftWriteGuard?.revisionStatus()==='conflict'){
        showErrorBanner('Another tab changed this save. Export any built work before reloading; this track was not built.');
        return;
    }
    const costCents=line.properties.cost*100;
    if(!Number.isSafeInteger(costCents)||costCents<=0){
        showErrorBanner('Could not check this construction price. Nothing was charged.');
        return;
    }
    const owner=simulationWorker,request=++careerTrackRequest,baseRevision=simulationRevision;
    const submission:PendingCareerTrack={owner,request,baseRevision,line,costCents,paint,focus,draft:captureCareerTrackDraft()};
    pendingCareerTrack=submission;
    try{
        owner.postMessage({type:'BUILD_CAREER_TRACK',payload:{request,baseRevision,line,lines:lines.features,stations:stations.features}});
    }catch{
        pendingCareerTrack=undefined;
        showErrorBanner('Could not check construction funds. Nothing was charged.');
        return;
    }
    for(const button of [finishLineBtn,quickFinish])if(button){
        if(careerFinishSpace.has(button))careerFinishSpace.set(button,'blocked');
        button.setAttribute('aria-disabled','true');
    }
    for(const hint of [modeHint,mapHint])if(hint)hint.textContent=CAREER_TRACK_PENDING;
    // A timeout is not proof that a paid message was rejected. Never retry it.
    submission.timer=window.setTimeout(()=>{
        if(pendingCareerTrack===submission)
            showErrorBanner('No track result has arrived. Do not submit it again. Check this mode’s save if you reload; unfinished drafts are not saved.');
    },6000);
}
function receiveCareerTrack(owner:Worker,reply:CareerTrackReceipt){
    const sent=pendingCareerTrack;
    if(!CAREER_MODE||ordinaryResetComplete||!sent||owner!==simulationWorker||sent.owner!==owner||
        reply?.request!==sent.request||reply.baseRevision!==sent.baseRevision||reply.lineId!==sent.line.id||
        reply.costCents!==sent.costCents||simulationRevision!==sent.baseRevision)return;
    if(reply.result==='accepted'){
        const p=reply.progress;
        if(reply.revision!==sent.baseRevision+1||!p||!Number.isSafeInteger(p.simTime)||p.simTime<simulationProgress.simTime||
            !Number.isSafeInteger(Math.round(p.budget*100))||p.budget<0||p.careerClock?.at!==p.simTime)return;
    }else if(reply.result==='funds'){
        if(!Number.isSafeInteger(reply.availableCents)||reply.availableCents>=sent.costCents)return;
    }else if(reply.result!=='unavailable')return;

    pendingCareerTrack=undefined;
    window.clearTimeout(sent.timer);
    for(const button of [finishLineBtn,quickFinish])button?.removeAttribute('aria-disabled');
    const ours=ownsCareerTrackDraft(sent.draft);
    const ownedFocus=ours&&sent.focus&&document.activeElement===sent.focus;
    if(reply.result!=='accepted'){
        if(mode==='draw-track')updateCostDisplay();
        const message=reply.result==='funds'?
            `Track costs ${QUOTE_FORMATTER.format(sent.costCents/100)}. ${formatLedger((sent.costCents-reply.availableCents)/100)} short. Nothing was charged.`:
            'Could not build this track on the current layout. Nothing was charged.';
        if(ours){for(const hint of [modeHint,mapHint])if(hint)hint.textContent=message;}
        else showErrorBanner(message);
        return;
    }
    // The receipt, not the painted renderer, owns the already-committed track and cents.
    simulationProgress=normalizeProgress(reply.progress);
    lines.features.push(sent.line);
    nextLineId++;
    const saved=updateSimulationNetwork(true,true,undefined,false,true);
    if(ours){
        if(map)setMode('none','paid-track');
        else{
            // Renderer recovery will paint a cleared editor, not sell the same draft again.
            mode='none';drawingLinePoints=[];draftUndo=[];draftRedo=[];moveDraftHandle=-1;trackAnchorCue=undefined;
            if(costDisplay)delete costDisplay.dataset.quoteTotal;
        }
    }else if(sent.parked&&blueprintMemory.owner===sent.parked){
        blueprintMemory.discard();renderBlueprintMemory();
    }
    updateDataSource('lines',lines);
    updateProgressDisplay();
    if(mode==='draw-track')updateCostDisplay();
    if(saved==='updated-elsewhere'||saved==='unavailable'||saved==='too-large'){
        let unsaved=draftStatus.unsavedCareerTracks;
        if(!unsaved||unsaved.worker!==owner||unsaved.writer!==draftWriteGuard)
            draftStatus.unsavedCareerTracks=unsaved={worker:owner,writer:draftWriteGuard,lines:new Set()};
        unsaved.lines.add(sent.line);
        updateCareerTrackSwitchNote();
    }
    if(saved==='updated-elsewhere')showErrorBanner('Track built in this tab, but another tab changed this save. Export layout before reloading.');
    else if(saved==='unavailable'||saved==='too-large')showErrorBanner('Track built in this tab, but could not be saved. See Build for recovery.');

    const source=sent.focus,{scene,generation,source:linesSource}=sent.paint;
    const active=document.activeElement;
    if(ownedFocus&&source&&map===scene&&mapGeneration===generation&&scene?.getSource('lines')===linesSource&&
        uiContainer.dataset.mapReady==='true'&&(active===source||active===document.body||active===null)){
        const dockTrack=uiContainer.querySelector<HTMLButtonElement>('button[data-dock-tool="draw-track"]');
        const targets=source===finishLineBtn?[buildTrackBtn,dockTrack]:[dockTrack,buildTrackBtn];
        pickLayerFocus(visibleLayerControl,...targets,map?.getCanvas?.())?.focus({preventScroll:true});
    }
}

function receiveCareerStop(owner:Worker,reply:CareerStopReceipt){
    const pending=pendingCareerStop;
    if(!CAREER_MODE||ordinaryResetComplete||!pending||owner!==simulationWorker||pending.owner!==owner||
        reply?.request!==pending.request||reply.baseRevision!==pending.baseRevision||reply.stationId!==pending.station.id||
        simulationRevision!==pending.baseRevision||reply.result==='accepted'&&reply.revision!==pending.baseRevision+1)return;
    pendingCareerStop=undefined;
    if(reply.result!=='accepted'){
        const message=reply.result==='funds'?
            `Station costs ${formatCurrency(STATION_BUILD_COST)}. ${formatLedger(STATION_BUILD_COST-reply.availableCents/100)} short.`:
            'Could not place this station on the current layout. Nothing was charged.';
        if(mode==='place-station'&&modeHint&&mapHint){
            modeHint.textContent=message;mapHint.textContent=message;
            if(reply.result==='funds')mapHint.dataset.stationBudgetRefusal=message;
        }else showErrorBanner(message);
        return;
    }
    // The worker applied the station and debit together. Adopt and save that same pair
    // before drawing it or accepting any Service/Demand output of the new revision.
    simulationProgress=normalizeProgress(reply.progress);
    stations.features.push(pending.station);
    nextStationId++;
    const saved=updateSimulationNetwork(true,true,undefined,false,true);
    updateDataSource('stations',stations);
    updateProgressDisplay();
    if(mode==='place-station')updateDrawingUIState();
    if(saved==='updated-elsewhere')showErrorBanner('Station built in this tab, but another tab changed this save.');
    else if(saved==='unavailable')showErrorBanner('Station built in this tab, but could not be saved.');
}

// --- INITIALIZATION ---

async function handleSaveApiConfig(event?:MouseEvent) {
    const styleUrlInput = document.getElementById('style-url-input') as HTMLInputElement;
    const accessTokenInput = document.getElementById('access-token-input') as HTMLInputElement;
    const control=document.getElementById('save-api-config');
    const explicit=!!event?.isTrusted&&event.currentTarget===control&&control instanceof HTMLButtonElement&&
        apiConfigModal.style.display==='flex'&&apiConfigModal.contains(control)&&visibleLayerControl(control)&&
        getComputedStyle(control).visibility==='visible';

    const modal=apiConfigModal;
    try{
        localStorage.setItem('mapStyleUrl', styleUrlInput.value.trim());
        localStorage.setItem('mapAccessToken', accessTokenInput.value.trim());
    }catch{
        const status=modal.querySelector<HTMLElement>('#map-settings-save-status');
        if(status&&modal===apiConfigModal&&modal.isConnected&&modal.style.display==='flex'){
            status.textContent='Couldn’t save all map settings. The current map was not reloaded.';
            status.hidden=false;
        }
        return;
    }

    hideApiConfigPanel();
    await reloadMap(undefined,false,'settings',explicit);
}

let settingsKeyboardReturn:{opener:HTMLButtonElement;modal:HTMLDivElement}|null=null;
function showApiConfigPanel(event?:MouseEvent) {
    const styleUrlInput = document.getElementById('style-url-input') as HTMLInputElement;
    const accessTokenInput = document.getElementById('access-token-input') as HTMLInputElement;
    const opener=document.getElementById('map-source-settings');
    const owned=event?.isTrusted&&event.detail===0&&event.currentTarget===opener&&opener instanceof HTMLButtonElement&&
        document.activeElement===opener&&visibleLayerControl(opener)&&getComputedStyle(opener).visibility==='visible'&&!ordinaryResetComplete;
    if(owned&&apiConfigModal.style.display==='flex')return;
    const otherDialog=owned&&document.querySelector('dialog[open],.modal-backdrop[style*="flex"]');

    styleUrlInput.value = localStorage.getItem('mapStyleUrl') || '';
    accessTokenInput.value = localStorage.getItem('mapAccessToken') || '';
    settingsKeyboardReturn=null;
    const modal=apiConfigModal;
    modal.style.display = 'flex';
    if(owned&&!otherDialog&&document.activeElement===opener&&apiConfigModal===modal&&modal.contains(styleUrlInput)&&
        visibleLayerControl(styleUrlInput)&&getComputedStyle(styleUrlInput).visibility==='visible'){
        styleUrlInput.focus({preventScroll:true});
        if(apiConfigModal===modal&&modal.style.display==='flex'&&document.activeElement===styleUrlInput)
            settingsKeyboardReturn={opener,modal};
    }
}

function hideApiConfigPanel() {
    const modal=apiConfigModal, owner=settingsKeyboardReturn;
    const before=owner?document.activeElement:null;
    const owned=owner?.modal===modal&&modal.style.display==='flex'&&!!before&&modal.contains(before);
    settingsKeyboardReturn=null;
    modal.style.display='none';
    const status=modal.querySelector<HTMLElement>('#map-settings-save-status');
    if(status){status.hidden=true;status.textContent='';}
    if(!owned||apiConfigModal!==modal||ordinaryResetComplete)return;
    const active=document.activeElement;
    if(active&&active!==before&&active!==document.body)return;
    if(document.getElementById('map-source-settings')===owner.opener&&visibleLayerControl(owner.opener)&&
        getComputedStyle(owner.opener).visibility==='visible'&&!document.querySelector('dialog[open],.modal-backdrop[style*="flex"]'))
        owner.opener.focus({preventScroll:true});
}

function showAboutPanel() {
    aboutModal.style.display = 'flex';
}
function hideAboutPanel() {
    aboutModal.style.display = 'none';
}

function createApiConfigPanel() {
    apiConfigModal = document.createElement('div');
    apiConfigModal.className = 'modal-backdrop';
    apiConfigModal.style.display = 'none';
    apiConfigModal.setAttribute('role','dialog');
    apiConfigModal.setAttribute('aria-labelledby','map-source-settings-title');

    apiConfigModal.innerHTML = `
        <div class="panel modal-content">
            <h3 id="map-source-settings-title">Map source settings</h3>
            <p class="modal-description">Provide a MapLibre-compatible style URL and an optional access token for high-detail map tiles.</p>
            <label for="style-url-input">Map Style URL</label>
            <input type="text" id="style-url-input" placeholder="e.g., mapbox://styles/mapbox/dark-v11">
            <label for="access-token-input">Access Token (optional)</label>
            <input type="text" id="access-token-input" placeholder="e.g., pk.eyJ1...">
            <div class="modal-actions">
                <button id="cancel-api-config">Cancel</button>
                <button id="save-api-config" class="primary">Save & Reload</button>
            </div>
            <p id="map-settings-save-status" class="mode-hint" role="alert" hidden></p>
        </div>
    `;

    uiContainer.appendChild(apiConfigModal);

    document.getElementById('save-api-config').onclick = handleSaveApiConfig;
    document.getElementById('cancel-api-config').onclick = hideApiConfigPanel;
    const modal=apiConfigModal;
    modal.onkeydown=event=>{
        const active=document.activeElement;
        if(!event.isTrusted||event.defaultPrevented||event.isComposing||apiConfigModal!==modal||
            modal.style.display!=='flex'||!active||!modal.contains(active))return;
        if(event.key==='Escape'){
            event.preventDefault();event.stopPropagation();hideApiConfigPanel();return;
        }
        if(event.key!=='Tab'||event.ctrlKey||event.metaKey||event.altKey||settingsKeyboardReturn?.modal!==modal)return;
        const controls=Array.from(modal.querySelectorAll<HTMLElement>('input,button')).filter(control=>
            control.tabIndex>=0&&!control.matches(':disabled')&&visibleLayerControl(control)&&getComputedStyle(control).visibility==='visible');
        const first=controls[0],last=controls.at(-1);
        if(!first||!last)return;
        const wrapped=event.shiftKey&&active===first?last:!event.shiftKey&&active===last?first:null;
        if(wrapped){event.preventDefault();wrapped.focus({preventScroll:true});}
    };
    apiConfigModal.onclick = (e) => {
        if (e.target === apiConfigModal) {
            hideApiConfigPanel();
        }
    };
}

function createAboutPanel() {
    aboutModal = document.createElement('div');
    aboutModal.className = 'modal-backdrop';
    aboutModal.style.display = 'none';
    
    aboutModal.innerHTML = `
        <div class="panel modal-content">
            <h3>About Metro Atlas</h3>
            <p class="modal-description">A transit network simulation game created with TypeScript, MapLibre GL JS, and a Web Worker for the simulation logic.</p>
            <h4>Data Sources</h4>
            <ul class="modal-list">
                <li>Map Tiles: Provided by user or fallback to OpenStreetMap.</li>
                <li>Demand Data: Procedurally generated for simulation purposes.</li>
            </ul>
            <h4>Libraries</h4>
            <ul class="modal-list">
                <li>MapLibre GL JS - <a href="https://maplibre.org/" target="_blank">maplibre.org</a></li>
            </ul>
            <div class="modal-actions">
                <button id="close-about-panel" class="primary">Close</button>
            </div>
        </div>
    `;

    uiContainer.appendChild(aboutModal);
    document.getElementById('close-about-panel').onclick = hideAboutPanel;
    aboutModal.onclick = (e) => {
        if (e.target === aboutModal) {
            hideAboutPanel();
        }
    };
}

function showBanner(message: string, id: string, className: string, timeout: number = 8000) {
    const rightPanel = document.querySelector('.right-panel');
    if (!rightPanel) return;

    const existingBanner = document.getElementById(id);
    if (existingBanner) existingBanner.remove();

    const banner = document.createElement('div');
    banner.id = id;
    banner.className = className;
    const text = document.createElement('span');
    text.textContent = message;
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.setAttribute('aria-label', 'Dismiss notice');
    dismiss.textContent = '×';
    banner.append(text, dismiss);
    
    banner.setAttribute('role','status');
    uiContainer.append(banner);banner.classList.add('ai-map-banner');
    
    const closeBtn = banner.querySelector('button');
    const removeBanner = () => banner.remove();
    closeBtn.onclick = removeBanner;
    
    if (timeout > 0) {
        if(id!=='metro-manual-save')setTimeout(removeBanner,timeout);
        else{
            const isCurrent=()=>banner.isConnected&&document.getElementById(id)===banner;
            const removeAfterBlur=()=>{
                if(document.activeElement===closeBtn)return;
                closeBtn.removeEventListener('blur',removeAfterBlur);
                if(isCurrent())removeBanner();
            };
            setTimeout(()=>{
                if(!isCurrent())return;
                // Do not remove the control while the player is on it.
                if(document.activeElement===closeBtn)closeBtn.addEventListener('blur',removeAfterBlur);
                else removeBanner();
            },timeout);
        }
    }
    return banner;
}

function showErrorBanner(message: string) {
    showBanner(`⚠️ ${message}`, 'error-banner', 'error-banner', 10000);
}

function handleIncidentEvent(payload: { id: number; active: boolean; message: string; }) {
    const { id, active, message } = payload;
    const bannerId = `incident-banner-${id}`;
    
    if (!active) {
        const banner = document.getElementById(bannerId);
        if (banner) banner.remove();
        return;
    }
    
    if (document.getElementById(bannerId)) return;

    showBanner(` BAHN-STÖRUNG: ${message}`, bannerId, 'incident-banner', 0);
}


function updateApiBanner() {
    const rightPanel = document.querySelector('.right-panel');
    if (!rightPanel) return;

    const existingBanner = document.getElementById('api-banner');
    if (existingBanner) existingBanner.remove();

    if (!readMapSetting('mapStyleUrl')) {
        const banner = document.createElement('div');
        banner.id = 'api-banner';
        banner.className = 'api-banner';
        banner.innerHTML = `${map instanceof SchematicMap ? 'Schematic map · no live tiles required.' : preferredBasemapLoaded ? CITY.name+' map from OpenFreeMap.' : 'Loading street map…'} <a href="#" id="banner-link">Optional custom style</a>.`;
        rightPanel.appendChild(banner);
        document.getElementById('banner-link').onclick = (e) => {
            e.preventDefault();
            showApiConfigPanel();
        };
    }
}

// --- SCENARIO MANAGEMENT ---
function handleExportScenario(statusNode?:HTMLElement,layoutCopy?:Layout) {
    const scenario = layoutCopy??{
        lines: lines.features,
        stations: stations.features,
    };
    const json=JSON.stringify(scenario);
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(json);
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", 'Metro-Atlas-'+ACTIVE_CITY+'-scenario.json');
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
    const notice=statusNode??document.getElementById('layout-export-notice');
    if(notice)notice.textContent=new TextEncoder().encode(json).byteLength>MAX_IMPORT_BYTES
        ?'This file is over Metro Atlas’s 2 MiB import limit. You can still keep the download.'
        :'Layout download requested. This copy includes tracks and stations, not balance or clock.';
}

let latestImportSelection=0;
function handleImportScenario() {
    if(ARL_MODE||CAREER_MODE||NYC_MODE||suppressSave)return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
        // A committed reset or edition switch can leave this page open if reload is blocked.
        if(suppressSave)return;
        const file = (e.target as HTMLInputElement).files[0];
        if (!file) return;
        const attempt=++latestImportSelection;
        if (file.size > MAX_IMPORT_BYTES) { draftStatus.textContent = 'Choose a JSON layout under 2 MB.'; return; }
        const reader = new FileReader();
        reader.onerror=()=>{
            if(!suppressSave&&attempt===latestImportSelection)draftStatus.textContent='Could not read the selected layout file. This file was not imported.';
        };
        reader.onload = (event) => {
            if(suppressSave||attempt!==latestImportSelection)return;
            try {
                const scenario = normalizeLayout(JSON.parse(event.target.result as string));
                loadScenario(scenario,false,'file-import');
            } catch (error) {
                draftStatus.textContent = error instanceof Error ? error.message : 'Could not import this layout.';
            }
        };
        reader.readAsText(file);
    };
    input.click();
}

function loadScenario(scenario: Layout, restoring = false, origin?:'file-import'):SaveOutcome {
    if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack)){showErrorBanner(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);return 'skipped';}
    const fileImport=origin==='file-import'&&!restoring&&!RUSH_MODE;
    const priorDraft=fileImport&&mode==='draw-track'&&costDisplay&&drawingLinePoints.length>=2?
        {handles:drawingLinePoints,alignment:JSON.stringify(seekAlignment()),capped:trackLayoutAtLimit(),
            quote:costDisplay,scene:map,drawingSource:map?.getSource('drawing-line')}:null;
    // Stop ids can be reused by a replacement layout.
    const hadStationService=clearStationService();
    const replacesStop=(id:number|string)=>{
        const prior=stations.features.find(stop=>stop.id===id)?.geometry.coordinates;
        const next=scenario.stations.find(stop=>stop.id===id)?.geometry.coordinates;
        return !prior||!next||prior[0]!==next[0]||prior[1]!==next[1];
    };
    if(hoveredStationId!==null&&replacesStop(hoveredStationId))clearStationHover();
    if(selectedStationId!==null&&replacesStop(selectedStationId)){
        selectStationForInspection(null);
        if(leftPanelMode==='station-details'&&panelOpen)showPanel(false);
    }
    // Clear existing network
    lines.features = [];
    stations.features = [];

    // Load new data
    lines.features = scenario.lines;
    stations.features = scenario.stations;
    
    // Reset IDs to avoid collisions
    const maxLineId = Math.max(0, ...lines.features.map(f => typeof f.id === 'number' ? f.id : 0));
    const maxStationId = Math.max(0, ...stations.features.map(f => typeof f.id === 'number' ? f.id : 0));
    nextLineId = maxLineId + 1;
    nextStationId = maxStationId + 1;
    
    // Update map and simulation
    updateDataSource('lines', lines);
    updateDataSource('stations', stations);
    const importedRevision=fileImport?simulationRevision+1:null;
    const saved=fileImport?updateSimulationNetwork(true,false,undefined,true):updateSimulationNetwork(!restoring);

    if(hadStationService&&leftPanelMode==='route-details')renderRouteDetailsPanel();
    if (restoring) draftStatus.textContent = 'Layout, balance, and clock restored. Press Run when ready. Trains start fresh.';
    // A paused imported layout has no current train positions until its first tick.
    // Forget the old positions even if this applied layout could not be saved.
    if(simulationRevision===importedRevision&&lines.features===scenario.lines&&stations.features===scenario.stations){
        if(trains.features.length){
            trains.features=[];
            updateDataSource('trains',trains);
        }
        // The same retained draft may gain/lose station anchors or cross the
        // saved-item cap without moving a single handle.
        if(priorDraft&&mode==='draw-track'&&drawingLinePoints===priorDraft.handles){
            const capChanged=trackLayoutAtLimit()!==priorDraft.capped&&costDisplay===priorDraft.quote&&
                map===priorDraft.scene&&priorDraft.drawingSource&&map?.getSource('drawing-line')===priorDraft.drawingSource;
            if(capChanged||JSON.stringify(seekAlignment())!==priorDraft.alignment)updateCostDisplay();
        }
    }
    return saved;
}


// --- UI RENDERING ---
function escapeHtml(text: unknown): string {
    return String(text ?? '').replace(/[&<>"']/g, char =>
      ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

function changeFleet(line:Feature<LineString>,delta:number,ownedReplaySetup=false){
    if(RUSH_MODE&&rushResetErased)return;
    if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack)){showErrorBanner(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);return;}
    if(RUSH_MODE&&rushStarted){showErrorBanner('Fleet changes take effect in your next Rush Hour setup.');return;}
    const current=fleetSize(line.properties.fleet),count=current+delta;
    if(!Number.isSafeInteger(count)||count===current||count<1||count>MAX_FLEET||rushState.done)return;
    if(ARL_MODE&&arlState.done){
        if(!ownedReplaySetup||ordinaryResetComplete||isPlaying||simulationProgress.simTime!==ARL_DRAIN_END||
            (delta!==1&&delta!==-1)||line.id===undefined||line.id!==selectedLineId||
            lines.features.length!==1||lines.features[0]!==line||connectedStopCount(stations.features,line)<2)return;
        // Replay rebuilds from this saved setup; the completed worker stays an observation of the old run.
        line.properties.fleet=count;
        storeLayout(captureArlReplaySavePlan(line));renderRouteDetailsPanel();
        return;
    }
    const sandbox=!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE;
    if(sandbox&&(line.id===undefined||line.id!==selectedLineId||!lines.features.includes(line)||connectedStopCount(stations.features,line)<2))return;
    if(RUSH_MODE&&delta>0){
        if(line.id===undefined||!lines.features.includes(line)||connectedStopCount(stations.features,line)<2)return;
        if(simulationProgress.budget<TRAIN_PURCHASE){
            showErrorBanner('Not enough money for another train in this challenge.');
            return;
        }
        payForConstruction(TRAIN_PURCHASE);
    }
    line.properties.fleet=count;
    fleetChangeMessage=count<(serviceCounts[String(line.id)]?.active??count)
        ? 'Trains leave service at a terminal after everyone gets off.' : '';
    if(sandbox&&line.id!==undefined){
        pendingRetainedFare=undefined;
        const edit={id:line.id,count,revision:simulationRevision,request:++fareFleetRequest};
        simulationWorker.postMessage({type:'SET_FLEET',payload:edit});
        pendingFareReset={kind:'fleet',...edit};
        estimateFare=emptyFareComparison();
    }else simulationWorker.postMessage({type:'SET_FLEET',payload:{id:line.id,count}});
    invalidateTrip();
    storeLayout();renderRush();
    if(leftPanelMode==='route-details')renderRouteDetailsPanel();
}
function recordRushResult(score:RushScore){
    const run=finishedRun(score,rushPlan,rushOperations);
    if(!run)return;
    rushCompared=!!rushBaseline;
    if(!rushBaseline){
        rushBaseline=run;
        rushBaselineInThisTabOnly=true;
        try{
            if(!rushResetErased&&draftWriteGuard?.revisionStatus()==='current'&&localStorage.getItem(RUSH_BASELINE_KEY)===null){
                const raw=JSON.stringify(run);
                localStorage.setItem(RUSH_BASELINE_KEY,raw);
                rushBaselineObserved=raw;
                rushBaselineInThisTabOnly=false;
            }
        }catch{/* A game result can still be shown locally without replacing another revision. */}
    }
}
function rushBaselineLabel(comparing:boolean){
    if(!rushBaseline)return 'First run finished';
    if(comparing)return rushBaselineInThisTabOnly?'Compared with first run in this tab':'Compared with saved first run';
    return rushBaselineInThisTabOnly?'First run kept in this tab':'First run saved for comparison';
}

function renderRush(){
    if(!rushCard)return;
    const line=rushChallengeLine(lines.features);
    const read=(selector:string)=>rushCard!.querySelector<HTMLElement>(selector)!;
    const write=(selector:string,value:string)=>{const el=read(selector);if(el.textContent!==value)el.textContent=value;};
    const resultBudget=rushState.done?rushClosingBudget:simulationProgress.budget;
    const report=rushReport(rushState,resultBudget??NaN),shown=report.total,uncleared=report.railUnfinished;
    write('[data-rush-title]',rushState.done?(rushState.passed?'Rush hour cleared':'Rush hour missed'):isPlaying?'Rush hour in progress':rushStarted?'Rush hour paused':'Beat the morning rush');
    write('[data-rush-budget-label]',rushState.done?'Cash at 07:35':'Cash left');
    write('[data-rush-budget]',resultBudget===null?'—':rushState.done&&!report.checks.budget?'Below $0':formatCurrency(resultBudget));
    write('[data-rush-arrivals]',formatNumber(rushState.arrived)+' / '+RUSH_RIDERS);
    write('[data-rush-share]',rushShareText(rushState)+(shown?' / '+Math.round(RUSH_SHARE*100)+'%':''));
    write('[data-rush-trips]',`Rail ${rushState.rail} · Drive ${rushState.car} · Walk ${rushState.walk}`);
    write('[data-rush-intake]',shown+' of '+RUSH_COHORT+(rushState.done?' trips decided':' trips released'));
    for(const [key,passed] of Object.entries(report.checks)){
        const el=read('[data-rush-goal="'+key+'"]');
        const known=key!=='budget'||resultBudget!==null;
        el.dataset.met=rushState.done&&known?String(passed):'';
        const status=el.querySelector('[data-rush-check]')!;
        const value=rushState.done?(known?(passed?'Met':'Missed'):'Unavailable'):'';
        if(status.textContent!==value)status.textContent=value;
    }
    const fleet=line?fleetSize(line.properties.fleet):0;
    write('[data-rush-fleet]',fleet?String(fleet):'—');
    write('[data-rush-fleet-unit]',fleet===1?' train':' trains');
    const firstSetup=!rushStarted&&!rushBaseline&&!!line;
    read('[data-rush-preflight]').hidden=!firstSetup;
    read('.rush-metrics').hidden=firstSetup;
    read('[data-rush-study]').hidden=!rushState.done||!rushFirstStudy||resultBudget===null;
    read('.rush-rules').hidden=rushState.done||firstSetup;
    if(firstSetup&&line){
        const study=previewRushSetup({fleet,interval:departureInterval(line.properties.interval),opening:rushCapitalBudget,network:rushNetworkKey(currentLayout())});
        read('[data-rush-test-metrics]').hidden=!study;
        if(study){
            const {trial,alternative}=study;
            write('[data-rush-study-slots]',trial.served+'/'+trial.scheduled+' slots ran');
            write('[data-rush-study-arrived]',trial.arrived+'/'+RUSH_RIDERS+' on time');
            write('[data-rush-study-share]',(100*trial.rail/RUSH_COHORT).toFixed(1)+'% rail');
            write('[data-rush-study-cash]',!study.coversCosts&&study.closingCents>=0?'The tested balance would finish below $0.':formatLedger(study.closingCents/100)+' estimated closing cash');
            write('[data-rush-study-target]',study.clearsTargets?'Test met all goals':'Test missed a goal');
            const extra=alternative.arrived-trial.arrived,net=alternative.netCents-trial.netCents;
            const example=study.capital>0?
                `A second train at the same interval served ${extra} more on time. ${study.alternativeCoversCosts?'It costs $18M to add.':'Your opening cash would not cover both the purchase and the tested run.'}`:
                trial.arrived===alternative.arrived?
                    'Three- and six-minute slots both delivered 147 riders with one train. Requesting more slots did not move more people on time.':
                    `With the same fleet, ${alternative.interval/60}-minute slots served ${Math.abs(extra)} ${extra>0?'more':'fewer'} on time, with ${formatLedger(Math.abs(net)/100)} ${net>0?'less':'more'} operating loss.`;
            write('[data-rush-study-learning]',example);
        }else write('[data-rush-study-learning]','No recorded trial for this setup. Run it to measure departures, arrivals, rail share and cash.');
    }
    if(rushState.done&&rushFirstStudy&&resultBudget!==null){
        const matched=rushStudyMatched(rushFirstStudy,rushState,rushOperations,resultBudget);
        write('[data-rush-study]',matched
            ?`Your run matched the trial: ${rushFirstStudy.trial.served}/${rushFirstStudy.trial.scheduled} scheduled slots and ${rushState.arrived} on-time arrivals.`
            :'Your setup trial and measured run differed. Use the actual result above.');
    }
    const explain=read('[data-rush-operations]');
    explain.hidden=!rushState.done||!rushOperations;
    if(rushState.done&&rushOperations){
        const o=rushOperations;
        write('[data-rush-slots]',o.served!==null?`${o.served} of ${o.scheduled} scheduled terminal departures ran on the challenge line.`:
            rushPlan?.interval===0?'Automatic dispatch: no scheduled slots to compare.':'Scheduled departure counts were unavailable.');
        write('[data-rush-cashdetail]',o.netCents!==null?`Fares ${formatLedger(o.fareCents!/100)} · Operating costs ${formatLedger(o.costCents!/100)} · Net ${formatLedger(o.netCents/100,true)}`:
            'Operating totals were unavailable.');
    }
    const deadline=rushFinalWaiting;
    const waiting=deadline&&deadline.rail===rushState.rail&&deadline.arrived===rushState.arrived?deadline.count:null;
    const platform=waiting===null?'':waiting===0?' No one was waiting on platforms at 07:35.':
        ` ${waiting} ${waiting===1?'was':'were'} still waiting on platforms at 07:35.`;
    write('[data-rush-hint]',rushState.done?`${rushState.rail} chose rail. ${rushState.arrived} arrived by 07:35${uncleared>0?`; ${uncleared} did not`:''}.${platform}`:
        rushStarted?'Choices are set for this run. Change them after the result.':`Get 210 riders to their stop by 07:35, win 60% of all 500 trips for rail, and finish with cash at or above $0.${!line&&lines.features.length>1?' More than one replacement line is available. Set each line’s trains and departures in Service.':''}`);
    const recap=read('[data-rush-debrief]');recap.hidden=!rushState.done;
    const replayNote=read('[data-rush-setup-note]');
    const prepared=rushStarted?undefined:rushPreparedReplay;
    replayNote.hidden=!prepared;
    if(prepared){
        const current=line?{fleet,interval:departureInterval(line.properties.interval),opening:rushCapitalBudget,network:rushNetworkKey(currentLayout())}:undefined;
        write('[data-rush-setup-note]',preparedRushReplayNote(prepared,current));
    }
    const target=read('[data-rush-recommended]'),tryButton=read('[data-rush-try]') as HTMLButtonElement;
    if(rushState.done){
        const edited=!!rushPlan&&(!line||rushNetworkKey(currentLayout())!==rushPlan.network||
            fleet!==rushPlan.fleet||departureInterval(line.properties.interval)!==rushPlan.interval||rushCapitalBudget!==rushPlan.opening);
        const coach=adviseRush(rushState,rushPlan,rushOperations);
        const recovery=resultBudget===null?null:rushFrequencyRecovery(rushState,rushPlan,rushOperations,resultBudget);
        const cashGap=resultBudget===null?null:rushEmptyReserveGap(rushState,rushPlan,resultBudget);
        target.hidden=tryButton.hidden=true;
        if(edited){
            write('[data-rush-next]','The result is for your previous setup. Run the new layout before using any advice.');
        }else if(resultBudget===null){
            write('[data-rush-next]','Closing cash wasn’t recorded. Run again before using a tested setup.');
        }else if(recovery){
            write('[data-rush-next]',rushFrequencyMessage(recovery));
        }else if(coach.kind==='fleet'||coach.kind==='economy'){
            const {from,recommended:next}=coach,match=next.trial;
            const arrivals=match.arrived-from.arrived;
            write('[data-rush-next]',coach.kind==='fleet'
                ?`Your train covered ${from.served} of ${from.scheduled} requested slots. Keep your slot spacing to test what a second train changes.`
                :`Keep two trains. Five-minute slots still met every goal in testing: ${Math.abs(arrivals)} ${arrivals>0?'more':'fewer'} on time, ${formatLedger((match.netCents-from.netCents)/100)} less operating loss.`);
            target.hidden=tryButton.hidden=false;
            write('[data-rush-recommend-goals]',`${match.arrived}/${RUSH_RIDERS} arrivals · ${(match.rail/RUSH_COHORT*100).toFixed(1)}% rail · ${match.served}/${match.scheduled} slots run`);
            write('[data-rush-recommend-cash]',`${formatLedger(next.nextOpeningCents/100)} opening ${formatLedger(match.netCents/100,true)} operations = ${formatLedger(next.closingCents/100)} estimated closing.`);
            write('[data-rush-try]',coach.kind==='fleet'?'Buy one train for $18M and set up replay':'Set up five-minute replay');
        }else if(coach.kind==='reserve'){
            const money=formatLedger(coach.deficitCents/100);
            write('[data-rush-next]',coach.priceShortCents>0&&coach.capital>0
                ?`Another train is unaffordable. The tested plan needs ${money} more to buy it and cover running costs.`
                :coach.capital>0?`You can pay for a train, but this trial would still close ${money} below $0. No purchase suggested.`
                :`The tested service needs ${money} more at 07:00 to finish with cash at or above $0.`);
        }else if(coach.kind==='efficient'){
            write('[data-rush-next]','At the default $72M start, this plan kept the most cash of the 40 tested fleet-and-slot combinations that cleared all goals.');
        }else if(cashGap!==null){
            const closing=cashGap<.005?'Cash finished below $0 by less than one cent.':`Cash finished at ${formatLedger(-cashGap)} (goal: $0 or more).`;
            write('[data-rush-next]',`${closing} A retry keeps your trains and purchases and starts at $0 again. Reset challenge starts fresh with ${formatCurrency(RUSH_BUDGET)} and clears this setup and first-run comparison.`);
        }else if(!rushPlan){
            write('[data-rush-next]','No single line was tracked for this run. The result covers the whole network. Use Service to adjust each line.');
        }else if(coach.kind==='unverified'&&coach.reason==='layout'){
            write('[data-rush-next]','The starter trials do not apply to this layout. Change one setting and compare your measured results.');
        }else if(coach.kind==='unverified'&&coach.reason==='unmatched'){
            write('[data-rush-next]','This run did not match the recorded trial. Use the actual result; no tested setup can be suggested here.');
        }else{
            write('[data-rush-next]','There is no recorded trial for this plan. Use the measured departures and costs to choose one setting to change.');
        }
    }
    const interval=read('[data-rush-interval]') as HTMLSelectElement;
    interval.disabled=!line||rushStarted;
    interval.value=String(departureInterval(line?.properties.interval));
    const comparison=read('[data-rush-comparison]');
    comparison.hidden=!rushState.done;
    read('[data-rush-experiment]').hidden=true;
    read('[data-rush-two-plans]').hidden=true;
    read('[data-rush-coverage]').hidden=true;
    if(rushState.done&&rushBaseline&&rushCompared){
        const run=finishedRun(rushState,rushPlan,rushOperations);
        if(run){
            const delta=rushDifference(rushBaseline,run);
            const signed=(x:number)=>x>0?'+'+x:x<0?'−'+Math.abs(x):'0';
            const baseline=rushBaseline.plan;
            const planName=baseline?` · ${baseline.fleet} ${baseline.fleet===1?'train':'trains'}, ${baseline.interval?`${baseline.interval/60} min slots`:'automatic departures'}`:'';
            write('[data-rush-comparison-title]',rushBaselineLabel(true)+planName);
            const measured=rushComparison(rushBaseline,run);
            const explainer={
                unknown:'Earlier setup details are unavailable. These are overall differences, not the effect of one change.',
                network:'The network or another route’s settings changed. These are overall differences.',
                mixed:'More than one setup value changed. These are overall differences.',
                fleet:'Only the fleet changed; departure slots stayed the same.',
                slots:'Only the departure slots changed; the fleet and network stayed the same.',
                repeat:'Same setup and same cohort.'
            }[measured.kind];
            write('[data-rush-experiment]',explainer);
            read('[data-rush-experiment]').hidden=false;
            if(measured.first&&measured.current){
                const describe=(o:RushOperations)=>{
                    const slots=o.served===null?'No slot tally':o.served+'/'+o.scheduled+' slots';
                    const net=o.netCents===null?'net unavailable':formatLedger(o.netCents/100,true)+' net';
                    return slots+' · '+net;
                };
                write('[data-rush-prior-ops]',describe(measured.first));
                write('[data-rush-current-ops]',describe(measured.current));
                read('[data-rush-two-plans]').hidden=false;
            }
            const coverage=matchedRushCoverage(rushBaseline,run);
            if(coverage){
                const switched=coverage.toSathon.changed+coverage.fromSathon.changed;
                const moreDepartures=coverage.noRiver.served-coverage.original.served;
                write('[data-rush-coverage-title]',`Why ${switched} trips switched to driving`);
                write('[data-rush-coverage-in]',`${coverage.toSathon.changed} of ${coverage.toSathon.total} switched`);
                write('[data-rush-coverage-out]',`${coverage.fromSathon.changed} of ${coverage.fromSathon.total} switched`);
                write('[data-rush-coverage-detail]',`${moreDepartures} more departures ran. The trips that switched still had a rail path, but reaching or leaving the remaining stops added about ${coverage.extraAccessMinutes} minutes in the model. The other ${coverage.otherTrips} trips kept the same mode.`);
                read('[data-rush-coverage]').hidden=false;
            }
            write('[data-rush-delta]',`${signed(delta.arrivals)} arrived · ${signed(delta.railPoints)} pp rail share · ${delta.avoidedCarTrips ? Math.abs(delta.avoidedCarTrips)+' '+(delta.avoidedCarTrips>0?'fewer':'more')+' car trips':'no change in car trips'}`);
        }
    }else if(rushState.done){
        write('[data-rush-comparison-title]',rushBaselineLabel(false));
        write('[data-rush-delta]',rushBaselineInThisTabOnly
            ?'This comparison is not saved. You can compare another run while this tab stays open.'
            :'Change one thing next time. The same 500 trips make the difference easier to see.');
    }
    const plus=read('[data-rush-add]') as HTMLButtonElement;
    const unservedSetup=!!line&&!rushStarted&&connectedStopCount(stations.features,line)<2;
    write('[data-rush-buy-help]',unservedSetup?'Connect two stations on this line to buy a train.':'Fleet · $18M per extra train');
    plus.disabled=!line||rushStarted||unservedSetup||fleetSize(line.properties.fleet)>=MAX_FLEET||simulationProgress.budget<TRAIN_PURCHASE;
    const button=read('[data-rush-run]') as HTMLButtonElement;
    button.disabled=!lines.features.length;
    button.textContent=rushState.done?'Set up another run':isPlaying?'Pause rush hour':rushStarted?'Resume rush hour':'Run rush hour';
    if(playBtn)playBtn.disabled=rushState.done;
    rushCard.dataset.outcome=rushState.done?(rushState.passed?'pass':'fail'):'active';
}
function prepareRush(replay=false){
    rushState=emptyRush();rushCompared=false; rushStarted=false; rushPlan=undefined; rushOperations=undefined; rushClosingBudget=null; rushFinalWaiting=null; rushFirstStudy=null;
    rushPreparedReplay=undefined;
    rushCard?.querySelectorAll<HTMLDetailsElement>('[data-rush-operations],[data-rush-coverage]').forEach(d=>d.open=false);
    if(!replay)rushCapitalBudget=RUSH_BUDGET;
    simulationProgress=rushOpeningProgress(rushCapitalBudget);
    updateProgressDisplay();
    simulationWorker.postMessage({type:'SET_RUSH',payload:{enabled:true}});
    simulationWorker.postMessage({type:'RESTORE_PROGRESS',payload:simulationProgress});
    if(!replay&&lines.features.length===0&&stations.features.length===0)loadScenario(rushStarterLayout(),true);
    else updateSimulationNetwork(false);
    storeLayout();renderRush();
}
type ArlOpeningCamera={scene:SchematicMap;canvas:HTMLCanvasElement;source:ReturnType<SchematicMap['getSource']>;
    revision:number;view:NonNullable<ReturnType<typeof captureMapView>>;route:Feature<LineString>;stops:Feature<Point>[]};
type EarlyArlRun={generation:number;worker:Worker;revision:number;route:Feature<LineString>;stops:Feature<Point>[]};
let arlMapOpened=false,pendingArlOpeningCamera:ArlOpeningCamera|null=null;
// Undefined before the first Run; null once that opportunity is declined or consumed.
let earlyArlRun:EarlyArlRun|null|undefined;

function fitArlOpeningMap(scene:typeof map,early?:EarlyArlRun|null){
    const route=lines.features[0],points=route.geometry.coordinates;
    const bounds=new maplibregl.LngLatBounds();
    for(const point of points)bounds.extend(point as [number,number]);
    const phone=matchMedia('(max-width:700px)').matches;
    const padding=phone?{top:95,bottom:380,left:24,right:28}:{top:95,bottom:110,left:355,right:72};
    const firstSimple=!arlMapOpened&&!pendingMapView&&phone&&scene instanceof SchematicMap;
    const late=firstSimple&&early&&isPlaying&&!arlState.done&&!ordinaryResetComplete&&early.worker===simulationWorker&&
        early.revision===simulationRevision&&early.route===route&&early.stops===stations.features;
    const eligible=firstSimple&&(late||panelOpen&&leftPanelMode==='construction'&&!isPlaying&&simulationProgress.simTime===ARL_START);
    arlMapOpened=true;
    if(scene instanceof SchematicMap){
        const source=scene.getSource('lines'),canvas=scene.getCanvas();
        if(source)scene.onOwnedKeyboardHome=()=>resetArlCorridorFromHome(scene,canvas,source);
    }
    const openingView=eligible?captureMapView(scene):null;
    scene.fitBounds(bounds,{padding,duration:0});
    if(!openingView||scene!==map||!sameHandoffCamera(openingView,captureMapView(scene)))return;
    const canvas=scene.getCanvas(),source=scene.getSource('lines');
    if(!source||!canvas.clientWidth||!canvas.clientHeight)return;
    const alreadyFramed=scene.hasPaddedFitViewport(padding)&&points.every(point=>{
        const {x,y}=scene.project(point);
        return x>=padding.left&&x<=canvas.clientWidth-padding.right&&y>=padding.top&&y<=canvas.clientHeight-padding.bottom;
    });
    if(!alreadyFramed){
        const opening={scene,canvas,source,revision:simulationRevision,view:openingView,route,stops:stations.features};
        if(late)revealArlOpeningAfterRun(opening);
        else pendingArlOpeningCamera=opening;
    }
}

function revealArlOpeningAfterRun(opening:ArlOpeningCamera){
    const {scene,canvas,source,revision,view,route,stops}=opening;
    if(!isPlaying||!ARL_MODE||panelOpen||!leftPanelContainer.hidden||!leftPanelContainer.inert||
        leftPanelMode!=='construction'||mode!=='none'||selectedStationId!==null||selectedLineId!==null||
        uiContainer.dataset.mapReady!=='true'||map!==scene||scene.getCanvas()!==canvas||
        scene.getSource('lines')!==source||simulationRevision!==revision||route!==lines.features[0]||
        stops!==stations.features||!sameHandoffCamera(view,captureMapView(scene))||
        document.querySelector('dialog[open],.modal-backdrop[style*="flex"],#network-layers.open:not([inert],[hidden])'))return;
    fitArlCorridor(route,stops,points=>fitCompactBangkokOpening(scene,points,15));
}

function resetArlCorridorFromHome(scene:SchematicMap,canvas:HTMLCanvasElement,source:NonNullable<ReturnType<SchematicMap['getSource']>>){
    if(!ARL_MODE||ordinaryResetComplete||uiContainer.dataset.mapReady!=='true'||scene!==map||
        scene.getCanvas()!==canvas||scene.getSource('lines')!==source||source.data!==lines||
        scene.getSource('stations')?.data!==stations||!visibleLayerControl(canvas)||getComputedStyle(canvas).visibility!=='visible'||
        leftPanelContainer.hidden===panelOpen||leftPanelContainer.inert===panelOpen||
        document.querySelector('dialog[open],.modal-backdrop[style*="flex"],#network-layers.open:not([inert],[hidden])'))return;
    const route=lines.features[0];
    if(!route||lines.features.length!==1||stations.features.length!==8)return;
    const inspector=panelOpen?leftPanelContainer.getBoundingClientRect():undefined;
    let fitted:boolean;
    if(matchMedia('(max-width:700px)').matches){
        fitted=fitArlCorridor(route,stations.features,points=>fitCompactBangkokOpening(scene,points,15,true,inspector));
    }else{
        const frame=canvas.getBoundingClientRect(),measured=inspector?serviceFitInsets(frame,inspector):null;
        if(inspector&&!measured)return;
        const padding={top:Math.max(95,measured?.top??0),bottom:Math.max(110,measured?.bottom??0),
            left:Math.max(inspector?355:28,measured?.left??0),right:Math.max(72,measured?.right??0)};
        fitted=fitArlCorridor(route,stations.features,points=>
            scene.fitRoutePath(points,padding,15,(points[0][1]+points[points.length-1][1])/2,null,true));
    }
    if(!fitted||map!==scene||scene.getCanvas()!==canvas||scene.getSource('lines')!==source||scene.getPitch()!==0)return;
    // Replay has no ordinary Bangkok camera observer; update the actual control only after this fit.
    const tilt=document.getElementById('atlas-camera-mode');
    if(tilt){
        if(tilt.textContent!=='3D')tilt.textContent='3D';
        if(tilt.getAttribute('aria-pressed')!=='false')tilt.setAttribute('aria-pressed','false');
    }
}

function fitArlCorridor(route:Feature<LineString>,stops:Feature<Point>[],fit:(points:number[][])=>boolean){
    const points=route.geometry.coordinates;
    if(fit(points))return true;
    // A narrow canvas cannot always hold the entire route at the current minimum zoom.
    // Frame the opening section through the fourth real stop, without implying the airport is in view.
    const first=stops[0]?.geometry.coordinates,fourth=stops[3]?.geometry.coordinates;
    if(!first||!fourth||points[0]?.[0]!==first[0]||points[0]?.[1]!==first[1])return false;
    const end=points.findIndex(point=>point[0]===fourth[0]&&point[1]===fourth[1]);
    return end>0&&fit(points.slice(0,end+1));
}

function renderArl(){
    if(!arlCard)return;
    const entries:Record<string,number>={released:arlState.released,arrived:arlState.arrived,
        waiting:arlState.waiting,onboard:arlState.onboard,unserved:arlState.unserved};
    for(const [key,n] of Object.entries(entries)){
        const el=arlCard.querySelector(`[data-arl-${key}]`)!;
        const value=formatNumber(n);if(el.textContent!==value)el.textContent=value;
    }
    const started=arlState.released>0;
    const button=arlCard.querySelector<HTMLButtonElement>('[data-arl-run]')!;
    button.textContent=arlState.done?'Replay same morning':isPlaying?'Pause replay':started?'Resume observed morning':'Run observed morning';
    const indicator=arlCard.querySelector('[data-arl-stage]')!;
    indicator.textContent=arlState.done?'REPLAY COMPLETE':isPlaying?'RUNNING':started?'Paused':'READY';
    if(playBtn&&arlState.done)playBtn.disabled=true;
}
function prepareArl(){
    if(isPlaying)setPlaying(false);
    const existing=lines.features[0];
    const fleet=fleetSize(existing?.properties.fleet);
    const interval=existing?departureInterval(existing.properties.interval):360;
    arlState=emptyArlScore();completedSessionTrips=0;
    if(playBtn)playBtn.disabled=false;
    simulationProgress={simTime:ARL_START,budget:ARL_BASE_BUDGET};
    updateProgressDisplay();
    if(cashflowDisplay)cashflowDisplay.textContent=formatCashflow(0,true);
    simulationWorker.postMessage({type:'SET_ARL',payload:{enabled:true}});
    simulationWorker.postMessage({type:'RESTORE_PROGRESS',payload:simulationProgress});
    loadScenario(arlCorridorLayout(fleet,interval),true);
    storeLayout();renderArl();
}
function createArlPanel(){
    const box=document.createElement('section');
    box.className='historic-arl-card';
    box.innerHTML=`<div class="mission-kicker">HISTORICAL REPLAY · 1 FEB 2018</div>
      <h3>Airport Rail Link</h3>
      <p>Replay 5,647 observed origin-to-destination trips between the eight ARL stations. Departures within 07:00–08:00, trains and costs are simulated. The mapped alignment uses the 2026 OSM snapshot.</p>
      <div class="arl-grid">
        <div><small>Released / 5,647</small><strong data-arl-released>0</strong></div>
        <div><small>Reached destination</small><strong data-arl-arrived>0</strong></div>
        <div><small>Waiting</small><strong data-arl-waiting>0</strong></div>
        <div><small>On board</small><strong data-arl-onboard>0</strong></div>
        <div><small>No rail connection</small><strong data-arl-unserved>0</strong></div>
        <div><small>At 08:45 report ends</small><strong data-arl-stage>READY</strong></div>
      </div>
      <p class="mode-hint">Before starting, set trains and departures in Service → Line 1. Changes mid-run affect that run. To compare from 07:00, finish and choose Replay same morning.</p>
      <button type="button" class="demo-button" data-arl-run>Run observed morning</button>
      <div class="arl-links"><a href="?city=bangkok">Back to Bangkok Sandbox</a>
        <a href="https://doi.org/10.3390/su13042178" target="_blank" rel="noopener noreferrer">Observed trip source</a></div>`;
    arlCard=box;
    const replayButton=box.querySelector<HTMLButtonElement>('[data-arl-run]')!;
    replayButton.onclick=event=>{
        const handoff=event?.isTrusted&&event.detail===0&&event.currentTarget===replayButton&&document.activeElement===replayButton
            &&panelOpen&&leftPanelMode==='construction'&&!isPlaying;
        const firstStart=!arlState.done&&!isPlaying&&event?{event,control:replayButton}:undefined;
        if(arlState.done)prepareArl();
        setPlaying(!isPlaying,firstStart);
        if(!handoff||!isPlaying||panelOpen||!leftPanelContainer.hidden||!leftPanelContainer.inert)return;
        const active=document.activeElement;
        // Compact playback closes this card. Do not reclaim focus moved elsewhere while starting.
        if((active===replayButton||active===document.body||active===null)&&visibleLayerControl(pauseBtn)&&getComputedStyle(pauseBtn).visibility==='visible')
            pauseBtn.focus({preventScroll:true});
    };
    constructionPanel.prepend(box);
    uiContainer.dataset.experience='arl';
}
function initializeRushBaseline(){
    try{
        rushBaselineObserved=localStorage.getItem(RUSH_BASELINE_KEY);
        rushBaseline=finishedRun(JSON.parse(rushBaselineObserved??'null'));
        rushBaselineInThisTabOnly=false;
    }catch{/* Keep the local run available, without assuming unreadable storage is empty. */}
}

function resetRushChallenge(report=showErrorBanner,complete=()=>{}){
    const blocked='Could not check the local challenge. Nothing was reset.';
    const changed='Rush setup or comparison changed in another tab. Nothing was reset. Export any layout you want to keep, then reload before resetting.';
    const partial='The setup slot was cleared, but the comparison could not be cleared.';
    if(!RUSH_MODE||DRAFT_KEY!==RUSH_DRAFT_KEY||suppressSave){report(blocked);return;}
    const setup=draftWriteGuard?.revisionStatus();
    if(setup==='conflict'){report(changed);return;}
    if(setup!=='current'||rushBaselineObserved===undefined){report(blocked);return;}
    try{
        if(localStorage.getItem(RUSH_BASELINE_KEY)!==rushBaselineObserved){report(changed);return;}
    }catch{report(blocked);return;}

    const currentSetup=draftWriteGuard?.revisionStatus();
    if(currentSetup!=='current'){report(currentSetup==='conflict'?changed:blocked);return;}
    try{localStorage.removeItem(DRAFT_KEY);}
    catch{report('Could not clear the Rush Hour setup. Nothing was reset.');return;}

    // Recheck after the first removal. Never roll anything back over a peer's newer data.
    try{
        if(localStorage.getItem(DRAFT_KEY)!==null||localStorage.getItem(RUSH_BASELINE_KEY)!==rushBaselineObserved){
            report(partial+' Rush Hour data changed in another tab. Reload to check.');return;
        }
        localStorage.removeItem(RUSH_BASELINE_KEY);
    }catch{report(partial+' Reload to check.');return;}

    // A denied or delayed reload must not bring either erased record back from this tab.
    rushResetErased=true;
    ordinaryResetComplete=true;
    suppressSave=true;
    complete();
    try{window.location.reload();}catch{/* Keep the erased receipt and outgoing writes suppressed. */}
}

function openRushReset(){
    if(!RUSH_MODE||DRAFT_KEY!==RUSH_DRAFT_KEY||suppressSave||document.getElementById('rush-reset-confirmation'))return;
    const openedGuard=draftWriteGuard,openedComparison=rushBaselineObserved;
    const dialog=document.createElement('dialog');
    dialog.id='rush-reset-confirmation';
    dialog.className='sandbox-save-dialog';
    dialog.setAttribute('aria-labelledby','rush-reset-title');
    dialog.setAttribute('aria-describedby','rush-reset-consequence');
    dialog.innerHTML=`<h2 id="rush-reset-title">Reset Rush Hour?</h2>
        <p id="rush-reset-consequence">Erase your saved Rush Hour tracks, stations, purchased trains and first-run comparison. Start again at 07:00 with ${formatCurrency(RUSH_BUDGET)}. Other game saves are untouched.</p>
        <p data-reset-error role="alert" hidden></p>
        <div class="sandbox-dialog-actions"><button type="button" data-reset-cancel autofocus>Cancel</button>
        <button type="button" data-reset-confirm>Erase and start fresh</button></div>`;
    document.body.append(dialog);
    const cancel=dialog.querySelector<HTMLButtonElement>('[data-reset-cancel]')!;
    const confirm=dialog.querySelector<HTMLButtonElement>('[data-reset-confirm]')!;
    const error=dialog.querySelector<HTMLElement>('[data-reset-error]')!;
    const report=(message:string)=>{error.textContent=message;error.hidden=false;};
    let recovery:HTMLElement|undefined,reload:HTMLButtonElement|undefined,mapSurface:HTMLElement|null=null;
    const showErased=()=>{
        const owned=document.activeElement===confirm;
        uiContainer.inert=true;
        mapSurface=document.getElementById('map');
        if(mapSurface)mapSurface.inert=true;
        recovery=document.createElement('section');
        recovery.id='ordinary-reset-recovery';recovery.hidden=true;
        recovery.setAttribute('aria-labelledby','rush-reset-recovery-title');
        const content=document.createElement('div'),title=document.createElement('h2'),instruction=document.createElement('p');
        title.id='rush-reset-recovery-title';title.textContent='Rush Hour setup erased.';
        instruction.setAttribute('role','status');instruction.textContent='Reload the page to start fresh.';
        reload=document.createElement('button');reload.type='button';reload.textContent='Reload Rush Hour';
        reload.onclick=event=>{
            if(!event?.isTrusted||event.currentTarget!==reload||!rushResetErased)return;
            try{window.location.reload();}catch{instruction.textContent='Reload was blocked. Reload this tab using your browser.';}
        };
        content.append(title,instruction,reload);recovery.append(content);document.body.append(recovery);
        confirm.disabled=true;
        cancel.textContent='Close';
        report('Rush Hour setup and first-run comparison were erased. Reload the page to start fresh.');
        if(owned)cancel.focus();
    };
    cancel.onclick=()=>dialog.close();
    dialog.onclose=()=>{
        dialog.remove();
        if(!recovery||!reload)return;
        recovery.hidden=false;
        const active=document.activeElement;
        if(!active||active===document.body||dialog.contains(active)||uiContainer.contains(active)||mapSurface?.contains(active))
            reload.focus({preventScroll:true});
    };
    confirm.onclick=event=>{
        if(!dialog.open||suppressSave||!event.isTrusted||event.currentTarget!==confirm)return;
        if(openedGuard!==draftWriteGuard||openedComparison!==rushBaselineObserved){
            report('Rush setup or comparison changed while this dialog was open. Nothing was reset. Close it and check the current setup.');
            return;
        }
        resetRushChallenge(report,showErased);
    };
    dialog.showModal();cancel.focus();
}

function addCareerTrackModeNote(link:HTMLAnchorElement){
    const note=document.createElement('p');
    note.id='career-track-mode-save-note';
    note.className='local-draft-note';
    note.hidden=true;
    link.setAttribute('aria-describedby',note.id);
    constructionPanel.appendChild(note);
    careerTrackModeNote=note;
    updateCareerTrackSwitchNote();
}
function renderRushEntry(){
    if(NYC_MODE){
        const career=document.createElement('a');
        career.className='rush-entry';
        const target=new URL(location.href);
        target.searchParams.set('city','new-york');
        target.searchParams.delete('challenge');
        target.searchParams.delete('reset');
        if(CAREER_MODE)target.searchParams.delete('rules');else target.searchParams.set('rules','career');
        career.href=target.href;
        career.textContent=CAREER_MODE?'Return to Sandbox · original NYC save':'Play Career · separate NYC save';
        constructionPanel.appendChild(career);
        if(CAREER_MODE){
            addCareerTrackModeNote(career);
            const note=document.createElement('p');note.className='mode-hint';
            const fare=CAREER_RULES.fareCents/100,scale=CAREER_RULES.multiplier;
            note.textContent=`Career · New games start at ${formatBoardingClock(CAREER_RULES.openingTime).slice(0,5)} with ${formatCurrency(CAREER_RULES.openingDollars)}. Saves keep their balance and clock. Each completed trip earns $${formatNumber(fare*scale)} ($${formatNumber(fare)} fare × ${scale}). No subsidies or grants.`;
            constructionPanel.prepend(note);
        }
        return;
    }
    if(ARL_MODE){createArlPanel();return;}
    if(!RUSH_MODE){
        const career=document.createElement('a');career.className='rush-entry';const target=new URL(location.href);
        target.searchParams.set('city','bangkok');
        target.searchParams.delete('challenge');target.searchParams.delete('reset');
        if(CAREER_MODE)target.searchParams.delete('rules');else target.searchParams.set('rules','career');
        target.searchParams.set(BANGKOK_MODE_LINK,CAREER_MODE?'sandbox':'career');
        career.href=target.href;career.textContent=CAREER_MODE?'Return to Sandbox · original save':'Play Career · 365× operations';
        constructionPanel.appendChild(career);
        if(CAREER_MODE){
            addCareerTrackModeNote(career);
            const note=document.createElement('p');note.className='mode-hint';note.textContent='Career · Start at 07:00 with a separate save. Earn fares, pay for train time, track and stations. No Sandbox grants. Start on the practice route or build your own.';constructionPanel.prepend(note);return;
        }
        const historical=document.createElement('a');historical.className='rush-entry';
        historical.textContent='Play Airport Rail Link · real 2018 trips';
        historical.href='?challenge=arl2018';
        constructionPanel.appendChild(historical);
        const link=document.createElement('a');
        link.className='rush-entry';link.textContent='Play Rush Hour challenge';
        link.href='?challenge=rush&map=simple';
        constructionPanel.appendChild(link);return;
    }
    uiContainer.dataset.experience='rush';
    initializeRushBaseline();
    rushCard=document.createElement('section');
    rushCard.className='rush-card';
    rushCard.setAttribute('aria-labelledby','rush-heading');
    rushCard.innerHTML=`<div class="rush-heading"><div class="mission-kicker">MISSION 01 · 07:00–07:35</div>
    <h3 id="rush-heading" data-rush-title tabindex="-1">Beat the morning rush</h3><div class="rush-route">Thon Buri <span>→</span> Sathon</div></div>
    <div class="rush-brief"><p data-rush-hint></p></div>
    <details class="rush-rules"><summary>What can I change?</summary>
      <p>Buy a train for $18M to give the line another vehicle. Departure slots are requests, not a promise: a train has to be at the terminal. Try changing just one setting per run.</p>
      <p>This is a fixed, fictional 500-trip morning. Choices are released until 07:25; trains run until 07:35. A retry keeps your tracks and purchased trains, but removes the last run’s fares and costs.</p>
    </details>
    <div class="rush-setup">
      <div class="rush-setup-item"><small id="rush-buy-help" data-rush-buy-help>Fleet · $18M per extra train</small><button type="button" data-rush-add aria-label="Buy one train for $18M" aria-describedby="rush-buy-help"><span><b data-rush-fleet></b><span data-rush-fleet-unit></span></span><span aria-hidden="true">+ Buy</span></button></div>
      <label class="rush-setup-item"><small>Terminal departures</small><select data-rush-interval aria-label="Rush hour departure interval">${INTERVAL_OPTIONS.map(n=>`<option value="${n}">${n?`Every ${n/60} min`:'Automatic'}</option>`).join('')}</select></label>
    </div>
    <section class="rush-preflight" aria-labelledby="rush-preflight-title" data-rush-preflight hidden>
      <h4 id="rush-preflight-title">Trial for these settings</h4><small>Recorded on the same 500 fictional trips, not your live result.</small>
      <div role="status" aria-atomic="true">
        <div data-rush-test-metrics hidden><p class="rush-test-metrics"><span data-rush-study-slots></span><span data-rush-study-arrived></span><span data-rush-study-share></span></p>
        <p class="rush-test-cash"><b data-rush-study-target></b> <span data-rush-study-cash></span></p></div>
        <p data-rush-study-learning></p>
      </div>
    </section>
    <div class="rush-metrics">
      <div data-rush-goal="arrivals"><small>Arrived by rail</small><strong data-rush-arrivals></strong><span data-rush-check></span></div>
      <div data-rush-goal="railShare"><small>Chose rail</small><strong data-rush-share></strong><span data-rush-check></span></div>
      <div data-rush-goal="budget"><small data-rush-budget-label>Cash left</small><strong data-rush-budget></strong><span data-rush-check></span></div>
    </div>
    <div class="rush-debrief" data-rush-debrief hidden>
      <strong>Your next move</strong><p data-rush-next></p>
      <div class="rush-trial" data-rush-recommended hidden><small>Tested on this corridor · same 500 trips</small>
        <p class="rush-trial-goals" data-rush-recommend-goals></p><p data-rush-recommend-cash></p>
      </div>
      <button type="button" class="rush-coach" data-rush-try aria-describedby="rush-try-note" hidden></button>
      <span class="rush-sr" id="rush-try-note">Starts a new setup, keeps the comparison, and does not run the simulation until you press Run.</span>
    </div>
    <button type="button" class="rush-primary" data-rush-run>Run rush hour</button>
    <p class="rush-study-result" data-rush-study hidden></p>
    <div class="rush-outcome" data-rush-comparison hidden><strong data-rush-comparison-title></strong><p data-rush-delta></p><p data-rush-experiment hidden></p><dl class="rush-two-plans" data-rush-two-plans hidden>
        <div><dt>First run</dt><dd data-rush-prior-ops></dd></div><div><dt>This run</dt><dd data-rush-current-ops></dd></div>
      </dl><details class="rush-rules rush-coverage" data-rush-coverage hidden><summary data-rush-coverage-title></summary>
        <small>Mode choices · measured on the same 500 fictional trips</small>
        <dl class="rush-two-plans">
          <div><dt>River interchange → Sathon</dt><dd data-rush-coverage-in></dd></div>
          <div><dt>Sathon → River interchange</dt><dd data-rush-coverage-out></dd></div>
        </dl><p data-rush-coverage-detail></p>
      </details></div>
    <div class="rush-rundown"><small data-rush-intake></small><p data-rush-trips></p></div>
    <p class="rush-setup-note" data-rush-setup-note role="status" hidden></p>
    <details class="rush-rules" data-rush-operations hidden><summary>Departures and operating costs</summary><p data-rush-slots></p><p data-rush-cashdetail></p></details>
    <div class="rush-links"><a href="?city=bangkok&map=simple">Sandbox</a><button type="button" data-rush-reset>Reset challenge</button></div>`;
    constructionPanel.appendChild(rushCard);
    rushCard.querySelector<HTMLButtonElement>('[data-rush-add]')!.onclick=()=>{
        const line=rushChallengeLine(lines.features);
        if(line)changeFleet(line,1);
    };
    rushCard.querySelector<HTMLSelectElement>('[data-rush-interval]')!.onchange=e=>{
        const line=rushChallengeLine(lines.features);
        if(line)changeInterval(line,Number((e.target as HTMLSelectElement).value));
    };
    const rushRunButton=rushCard.querySelector<HTMLButtonElement>('[data-rush-run]')!;
    rushRunButton.onclick=event=>{
        if(rushResetErased)return;
        if(rushState.done){prepareRush(true);rushCard?.querySelector<HTMLElement>('[data-rush-title]')?.focus();return;}
        const handoff=event?.isTrusted&&event.detail===0&&event.currentTarget===rushRunButton&&document.activeElement===rushRunButton&&
            panelOpen&&leftPanelMode==='construction'&&!isPlaying&&visibleLayerControl(rushRunButton)&&getComputedStyle(rushRunButton).visibility==='visible';
        setPlaying(!isPlaying);
        if(!handoff||!isPlaying||panelOpen||!leftPanelContainer.hidden||!leftPanelContainer.inert)return;
        const active=document.activeElement;
        if((active===rushRunButton||active===document.body||active===null)&&visibleLayerControl(pauseBtn)&&getComputedStyle(pauseBtn).visibility==='visible')
            pauseBtn.focus({preventScroll:true});
    };
    rushCard.querySelector<HTMLButtonElement>('[data-rush-try]')!.onclick=()=>{
        if(rushResetErased||!rushState.done||rushClosingBudget===null)return;
        const coach=adviseRush(rushState,rushPlan,rushOperations);
        const line=rushChallengeLine(lines.features);
        if(coach.kind!=='fleet'&&coach.kind!=='economy')return;
        if(!line||!rushPlan||rushNetworkKey(currentLayout())!==rushPlan.network||
            fleetSize(line.properties.fleet)!==rushPlan.fleet||departureInterval(line.properties.interval)!==rushPlan.interval||
            rushCapitalBudget!==rushPlan.opening){
            showErrorBanner('The setup changed since the result. Set up another run to compare your current plan.');return;
        }
        const trial=coach.recommended.trial;
        const prepared={kind:coach.kind,plan:{fleet:trial.fleet,interval:trial.interval,
            opening:rushPlan.opening-coach.recommended.capital,network:rushPlan.network}};
        prepareRush(true);
        if(coach.kind==='fleet')changeFleet(line,1);
        else changeInterval(line,trial.interval);
        rushPreparedReplay=prepared;
        renderRush();
        rushCard!.querySelector<HTMLElement>('[data-rush-run]')?.focus();
    };
    rushCard.querySelector<HTMLButtonElement>('[data-rush-reset]')!.onclick=()=>openRushReset();
    renderRush();
}
function serviceName(line:Feature<LineString>){
    const badge=mappedRouteBadge(line);
    return line.properties.sharedWith? `Express · Line ${line.properties.sharedWith}` : `${badge??'Line '+line.id} · Local`;
}
function createExpress(line:Feature<LineString>){
    if(RUSH_MODE&&rushResetErased)return;
    if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack)){showErrorBanner(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);return;}
    if(!isPersistableExpressParentId(line.id))return;
    if(line.properties.sharedWith||lines.features.some(f=>f.properties.sharedWith===line.id)||
        connectedStopCount(stations.features,line)<3||lines.features.length+stations.features.length>=1000)return;
    if(RUSH_MODE&&simulationProgress.budget<2*TRAIN_PURCHASE){
        showErrorBanner('An express fleet requires two trains ($36M) in this challenge.');return;
    }
    if(isPlaying)setPlaying(false);
    if(RUSH_MODE)payForConstruction(2*TRAIN_PURCHASE);
    const id=nextLineId++;
    lines.features.push({type:'Feature',id,geometry:line.geometry,
        properties:{...line.properties,id,sharedWith:line.id,fleet:2,interval:0,cost:0,color:'#C44E25'}});
    updateDataSource('lines',lines);
    updateSimulationNetwork(true,false,undefined,false,false,lines.features.includes(line)?'express-edit':undefined);
    setSelectedLine(id);
}
function removeExpress(line:Feature<LineString>){
    if(RUSH_MODE&&rushResetErased)return;
    if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack)){showErrorBanner(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);return;}
    if(!line.properties.sharedWith)return;
    const owned=lines.features.includes(line);
    if(isPlaying)setPlaying(false);
    lines.features=lines.features.filter(l=>l.id!==line.id);
    updateDataSource('lines',lines);
    updateSimulationNetwork(true,false,undefined,false,false,owned?'express-edit':undefined);
    setSelectedLine(line.properties.sharedWith);
}
function changeInterval(line:Feature<LineString>,value:number,ownedReplaySetup=false){
    if(RUSH_MODE&&rushResetErased)return;
    if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack)){showErrorBanner(pendingCareerStop?CAREER_STOP_PENDING:CAREER_TRACK_PENDING);return;}
    if(RUSH_MODE&&rushStarted){showErrorBanner('Departure settings can change in your next Rush Hour setup.');return;}
    const interval=departureInterval(value);
    const changed=departureInterval(line.properties.interval)!==interval;
    if(ARL_MODE&&arlState.done){
        if(!ownedReplaySetup||ordinaryResetComplete||isPlaying||line.id!==selectedLineId||
            interval!==value||!changed||!currentEndedArlTimetable(line))return;
        line.properties.interval=interval;
        storeLayout(captureArlReplaySavePlan(line));renderRouteDetailsPanel();
        return;
    }
    if(changed)estimateFare=emptyFareComparison();
    line.properties.interval=interval;
    const edit=changed&&line.id!==undefined?serviceScheduleFeedback.begin(simulationRevision,line.id,interval):undefined;
    simulationWorker.postMessage({type:'SET_INTERVAL',payload:edit??{id:line.id,interval}});
    if(edit&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE){
        pendingRetainedFare=undefined;
        pendingFareReset={kind:'interval',...edit};
    }
    if(changed)invalidateTrip();
    const outcome=storeLayout();
    if(CAREER_MODE&&edit&&panelOpen&&leftPanelMode==='route-details')serviceScheduleFeedback.recordSave(edit,outcome);
    renderRush();
    if(leftPanelMode==='route-details')renderRouteDetailsPanel();
}

function rememberEndedArlTimetable(worker:Worker,revision:number,at:number,services?:Record<string,ServiceStats>){
    if(worker!==simulationWorker||revision!==simulationRevision||at!==ARL_DRAIN_END)return;
    const route=lines.features.length===1?lines.features[0]:undefined;
    const report=route?.id===undefined?undefined:services?.[String(route.id)];
    if(!route||!report||!Array.isArray(report.recent))return;
    const {headway,platformWait,recent,dispatchReliability}=report;
    // The actual final tick says whether the last window had slots, not its numeric cadence.
    endedArlTimetable={worker,revision,route,window:{headway,platformWait,recent,dispatchReliability}};
}

function currentEndedArlTimetable(line:Feature<LineString>){
    const record=endedArlTimetable;
    return record&&record.worker===simulationWorker&&record.revision===simulationRevision&&record.route===line&&
        lines.features.length===1&&lines.features[0]===line&&simulationProgress.simTime===ARL_DRAIN_END?record.window:null;
}

function endedArlTimetableSummary(window:ArlTimetableWindow){
    const slots=window.dispatchReliability;
    if(!slots)return 'Last timetable window: Auto release; no reserved slots.';
    const {onTime,late,canceled,pending}=slots;
    return `Last timetable window: ${formatNumber(onTime)} on time · ${formatNumber(late)} released late · ${formatNumber(canceled)} canceled · ${formatNumber(pending)} still held.`;
}
function updateFundingDisplay(){
    const target=document.querySelector('[data-city-funding]');
    if(!target)return;
    const funding=normalizeFunding(simulationProgress.funding);
    const earned=fundingEarned(funding);
    const next=CITY_CONTRACTS.find(c=>funding[c.metric]<c.target);
    // The arrivals award remains attainable before completing the transfer award.
    const arrivals=next?.metric==='transfers'?CITY_CONTRACTS.find(c=>c.metric==='arrivals'&&funding.arrivals<c.target):undefined;
    const describe=(c:(typeof CITY_CONTRACTS)[number])=>arrivals
        ? (c.metric==='arrivals'?'Arrivals':'Transfers')+' '+funding[c.metric]+'/'+c.target+' ('+formatCurrency(c.award)+')'
        : formatCurrency(c.award)+' at '+c.target+' '+c.metric+' · '+funding[c.metric]+'/'+c.target;
    const text=next
        ? (earned?formatCurrency(earned)+' earned · ':'')+describe(next)+(arrivals?' · '+describe(arrivals):'')
        : formatCurrency(earned)+' earned · All contracts complete';
    if(target.textContent!==text)target.textContent=text;
}
function renderFareComparison(container:HTMLElement){
    const waitingForNyc=NYC_MODE&&nycDemandState!=='ready';
    const samples=waitingForNyc?0:estimateFare.samples;
    for(const {cents} of FARE_PLANS){
        const count=estimateFare.rail[cents];
        const share=samples?count/samples:0;
        const row=container.querySelector(`[data-fare-option="${cents}"]`);
        if(!row)continue;
        const pct=row.querySelector('td')!;
        const sales=row.querySelector('td:last-child')!;
        const nextShare=samples?(share*100).toFixed(1)+'%':'—';
        const nextSales=samples?formatLedger(share*cents):'—';
        if(pct.textContent!==nextShare)pct.textContent=nextShare;
        if(sales.textContent!==nextSales)sales.textContent=nextSales;
    }
    const sample=container.querySelector('[data-fare-samples]');
    const note=waitingForNyc?(nycDemandState==='loading'?'Loading New York commute data for fare comparison…':
        'New York commute data is unavailable. Trains can still run, but fares can’t be compared without it.')
        :samples?formatNumber(samples)+(NYC_MODE
        ? ' modeled trip attempts compared at all three fares, including attempts without a rail route. Gross is estimated fare revenue, not actual sales or profit. Capacity limits and running costs are excluded.'
        : ' modeled trips tested at all three prices. Capacity and running costs are not included here.'):'Run trains to compare prices on the same modeled trips.';
    if(sample&&sample.textContent!==note)sample.textContent=note;
}
function renderRouteDetailsPanel() {
    servicePanelRender++;
    const container = routeDetailsPanel;
    const line = lines.features.find(f => f.id === selectedLineId);
    const stopPattern=line?serviceStopPattern(line):null;
    const returnStop=stationServiceStop();
    const ordinarySandbox=!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE;
    const unsupportedExpressParent=!!line&&line.properties.sharedWith===undefined&&!isPersistableExpressParentId(line.id);
    // Imports can replace every feature without changing IDs or vertex counts.
    const lineSignature = JSON.stringify([simulationRevision, selectedLineId, lines.features.map(f => [f.id,f.geometry.coordinates.length]),returnStop?.id,returnStop?.properties.name]);
    let restoreSelector:string|undefined;
    const restoreServiceFocus=()=>{
        if(!restoreSelector||!panelOpen||leftPanelMode!=='route-details')return;
        const target=container.querySelector<HTMLElement>(restoreSelector);
        const fallback=container.querySelector<HTMLElement>('select[aria-label="Choose a line"]')??
            container.querySelector<HTMLElement>('.operations-heading h3');
        (target&&!target.matches(':disabled,[hidden]')?target:fallback)?.focus({preventScroll:true});
    };
    if (lineSignature !== routePanelSignature) {
        routePanelSignature = lineSignature;
        const focused=container.ownerDocument.activeElement;
        if(focused&&container.contains(focused))restoreSelector=[
            'select[aria-label="Choose a line"]','select[aria-label="Departure interval"]',
            'button[data-fleet="-1"]','button[data-fleet="1"]','button[data-express-action]',
            'button[data-station-return]','button[data-fit-city]','[data-map-ridership]','[data-fare-policy]',
            '.departure-log > summary','.fare-comparison > summary',
        ].find(selector=>focused.matches(selector))??'select[aria-label="Choose a line"]';
        const historyWasOpen=renderedServiceId===selectedLineId&&container.querySelector<HTMLDetailsElement>('.departure-log')?.open;
        renderedServiceId=selectedLineId;
        const warnExpressRemoval=Boolean(line?.properties.sharedWith)&&ordinarySandbox;
        const describeExpressAdd=(ordinarySandbox&&!line?.properties.sharedWith)||(unsupportedExpressParent&&!ARL_MODE);
        const options = lines.features.map(f => `<option value="${Number(f.id)}"${f.id === selectedLineId ? ' selected' : ''}>${escapeHtml(serviceName(f))}</option>`).join('');
        container.innerHTML = `
            <div class="operations-heading"><small>DISPATCH DESK</small><h3 tabindex="-1">Service control</h3></div>
            ${returnStop?`<button type="button" class="sf-plan" data-station-return>Back to ${escapeHtml(returnStop.properties.name)}</button>`:''}
            ${options ? `<label class="fleet-picker route-chooser">Route <select aria-label="Choose a line"><option value="">All routes</option>${options}</select></label>
            <button type="button" class="sf-plan sf-fit" data-compact-fit="true" data-fit-city>${line?`Fit ${escapeHtml(serviceName(line))} on map`:'Fit built network on map'}</button><p class="mode-hint" data-fit-service-status role="status"></p>` :
              '<p class="mode-hint">Build a line linking two stations to start a service.</p>'}
            ${line?`<section class="line-account" aria-label="Selected line accounts">
                <header><strong>${escapeHtml(serviceName(line))}</strong><span>THIS SESSION</span></header>
                <div class="line-account-net"><span>Line contribution</span><strong data-line-net>$0.00</strong></div>
                <dl>
                  <div><dt>Ticket revenue</dt><dd data-line-revenue>$0.00</dd></div>
                   ${RUSH_MODE||ARL_MODE||CAREER_MODE?'':'<div><dt>Service contract</dt><dd data-line-support>$0.00</dd></div>'}
                  <div><dt>${CAREER_MODE?'Track upkeep':'Train running'}</dt><dd data-line-movement>$0.00</dd></div>
                  <div><dt>${CAREER_MODE?'Train operation':'Train crew'}</dt><dd data-line-crew>$0.00</dd></div>
                  <div><dt>Paid trips using line</dt><dd data-line-paid>0</dd></div>
                </dl>
                <p>Shared station costs are counted in the network total, not charged twice.</p>
            </section>`:''}
            <div class="ledger-inline">Available budget <strong data-ledger-budget>${formatBudget(simulationProgress.budget)}</strong></div>
            ${RUSH_MODE||ARL_MODE?'':`<div class="mode-panel"><small>MODE CHOICE · MODELED TRIPS THIS SESSION</small>
            <div class="mode-panel-bar" aria-hidden="true"><i data-mode-bar="rail"></i><i data-mode-bar="car"></i><i data-mode-bar="walk"></i></div>
            <div class="mode-panel-labels"><span>Rail <b data-mode-value="rail">—</b></span><span>Drive <b data-mode-value="car">—</b></span><span>Walk <b data-mode-value="walk">—</b></span></div>
            <p class="mode-hint" data-local-demand>Station catchment trips start once service is running.</p></div>`}
            <div class="transfer-strip" aria-label="Operating accounts, this session">
              <div><small>${CAREER_MODE?'Fare income · 365×':'Ticket sales'}</small><strong data-fare-receipts>${formatLedger(fareReceipts)}</strong></div>
              <div><small>Running costs</small><strong data-running-cost>${formatLedger(operatingSpend)}</strong></div>
              <div><small>Operating net</small><strong data-operating-net>${formatLedger(fareReceipts+servicePayments-operatingSpend,true)}</strong></div>
            </div>
            ${RUSH_MODE||ARL_MODE||CAREER_MODE?'':`<div class="ledger-inline"><span>Service contract income</span><strong data-service-payments>${formatLedger(servicePayments)}</strong></div>
            <p class="mode-hint">The city pays ${formatLedger(SANDBOX_SERVICE_PAYMENT)} per completed Sandbox trip. It does not pay for empty trains or waiting riders.</p>`}
            <p class="mode-hint">Network total includes <strong data-station-overhead>$0.00</strong> in shared station costs. Construction is separate.</p>
            ${RUSH_MODE||ARL_MODE||CAREER_MODE?'':`<div class="ledger-inline city-funding-card"><span>City construction funding</span><strong data-city-funding></strong><small>Earn new construction money by getting riders to their stops.</small></div>`}
            ${CAREER_MODE?`<details class="fare-comparison" data-career-info><summary>Career · How your cash moves</summary><p>$3 flat ticket. One completed journey credits $1,095, even with transfers. No service subsidy or capital grants.</p><p>Train operations: $125 per train-hour × 365, billed every 15 game minutes. Track upkeep: $1 per metre of rail alignment per day. Station: $1,200 per station/day. Upkeep posts every 5 game minutes. Building is paid once. These local cost rates are game calibration.</p><a href="https://www.subwaybuilder.com/docs/api-reference/constants" target="_blank" rel="noopener noreferrer">Reference finance rules</a></details>`:RUSH_MODE||ARL_MODE?'':`<div class="fare-policy-card">
              <label class="fleet-picker">Passenger fare <select aria-label="Passenger fare" data-fare-policy aria-describedby="sandbox-fare-save">
                ${FARE_PLANS.map(({cents,name})=>`<option value="${cents}"${cents===fareCents(simulationProgress.fareCents)?' selected':''}>${name} · ${formatLedger(cents/100)}</option>`).join('')}
              </select></label>
              <p id="sandbox-fare-save" class="mode-hint" role="status" hidden></p>
              <p class="mode-hint">One fare per completed journey, including transfers. New prices apply to new riders.</p>
              <details class="fare-comparison"><summary>Compare fare plans</summary>
                <table aria-label="Estimated comparison of fare plans"><thead><tr><th>Fare</th><th>Choose rail</th><th>${NYC_MODE?'Est. gross / 100 attempts':'Gross / 100 trips'}</th></tr></thead>
                  <tbody>${FARE_PLANS.map(({cents})=>`<tr data-fare-option="${cents}"><th scope="row">${formatLedger(cents/100)}</th><td>—</td><td>—</td></tr>`).join('')}</tbody>
                </table><p class="mode-hint" data-fare-samples></p>
              </details></div>`}
            <div class="list-item"><span title="Completed rail trips that made at least one transfer.">Trips with transfers</span><strong data-transfers-delivered>${formatNumber(transfersDelivered)}</strong></div>
            ${line ? `<div class="fleet-card">
                <p class="mode-hint" data-service-pattern${describeExpressAdd?' id="express-add-context"':''}></p>
                <button type="button" class="express-control" data-express-action${warnExpressRemoval?' aria-describedby="express-remove-note"':describeExpressAdd?' aria-describedby="express-add-context"':''}>${line.properties.sharedWith?'Remove express service':(RUSH_MODE?'Add express · $36M':'Add express service')}</button>
                ${warnExpressRemoval?'<p class="mode-hint" id="express-remove-note">Removal clears waiting and onboard riders across all lines. Press Run to restart the remaining trains.</p>':''}
                <div class="fleet-heading"><div><div class="mission-kicker">ASSIGNED TRAINS</div><strong data-fleet-target></strong></div>
                <div class="fleet-controls"><button type="button" data-fleet="-1" aria-label="Remove one train"${RUSH_MODE?' aria-describedby="rush-fleet-help"':''}>−</button>
                <button type="button" data-fleet="1" aria-label="Add one train">+</button></div></div>
                <p class="mode-hint" data-fleet-live></p>
                <p class="mode-hint" role="status" data-fleet-message${RUSH_MODE?' id="rush-fleet-help"':''}></p>
                <label class="fleet-picker schedule-picker">Departures <select aria-label="Departure interval"${CAREER_MODE?' aria-describedby="career-interval-save"':''}>
                ${INTERVAL_OPTIONS.map(n=>`<option value="${n}"${n===departureInterval(line.properties.interval)?' selected':''}>${n?`Every ${n/60} min`:'As trains arrive'}</option>`).join('')}
                </select></label>
                ${CAREER_MODE?'<p id="career-interval-save" class="mode-hint" role="status" hidden></p>':''}
                <dl class="fleet-metrics"><div><dt>Target headway</dt><dd data-headway></dd></div>
                <div><dt${CAREER_MODE?' title="Based on assigned trains only. Track and station upkeep are separate. Withdrawing trains still incur costs until they leave service."':''}>${CAREER_MODE?'Planned train cost / hr':ARL_MODE?'Planned crew / hr':'Crew / hr'}</dt><dd data-fleet-cost></dd></div>
                <div><dt>Measured headway</dt><dd data-measured-headway></dd></div>
                <div><dt>Avg. platform wait</dt><dd data-platform-wait></dd></div></dl>
                <p class="mode-hint schedule-summary" data-slot-summary></p>
                <p class="mode-hint route-signal-summary" data-signal-summary hidden></p>
                <details class="departure-log"><summary>Recent terminal departures</summary><div data-departures></div></details>
            </div>
            <button type="button" data-map-ridership aria-pressed="${mapRidership}">${mapRidership?'Hide ridership map':'Show ridership map'}</button>
            <div class="list-item total"><span title="Counts each ride leg on this line when its trip completes.">Legs on this line from trips completed today</span><strong data-line-riders></strong></div>
            ${ordinarySandbox?'<div class="list-item"><span title="Riders ready to board this service next, in either direction; walking transfers are not counted.">Ready for this service</span><strong data-service-ready>—</strong></div>':''}
            <h4 data-queues-heading tabindex="-1">${ordinarySandbox?'Station queues · all services':'Station queues'}</h4><div class="list-container" data-queues></div><div data-observed-route class="ai-observed"></div>` : ''}
        `;
        const back=container.querySelector<HTMLButtonElement>('[data-station-return]');
        if(back)back.onclick=()=>{
            if(!stationServiceStop()){
                clearStationService();renderRouteDetailsPanel();
                container.querySelector<HTMLSelectElement>('.route-chooser select')?.focus({preventScroll:true});
                return;
            }
            const serviceId=selectedLineId;
            setLeftPanelMode('station-details');
            const chip=[...stationDetailsPanel.querySelectorAll<HTMLButtonElement>('[data-station-service]')]
                .find(button=>button.dataset.stationService===String(serviceId));
            (chip??stationDetailsPanel.querySelector<HTMLButtonElement>('.sf-plan'))?.focus({preventScroll:true});
        };
        const history=container.querySelector<HTMLDetailsElement>('.departure-log');
        if(history&&historyWasOpen)history.open=true;
        // Guard even the short window before the worker acknowledges a replacement.
        const displayedId=line?.id,displayedExpress=Boolean(line?.properties.sharedWith),displayedRevision=simulationRevision;
        const currentService=()=>
            displayedId!==undefined&&displayedId===selectedLineId?lines.features.find(f=>f.id===displayedId):undefined;
        const ownsReplaySetup=(event:Event|undefined,control:HTMLElement,current:Feature<LineString>)=>
            !!event?.isTrusted&&event.currentTarget===control&&panelOpen&&leftPanelMode==='route-details'&&
            container===routeDetailsPanel&&container.contains(control)&&displayedRevision===simulationRevision&&current===line&&
            visibleLayerControl(control)&&getComputedStyle(control).visibility==='visible'&&
            !document.querySelector('dialog[open],.modal-backdrop[style*="flex"],#network-layers.open:not([inert],[hidden])');
        const fleetCard=container.querySelector('.fleet-card');
        if(fleetCard)container.querySelector('.line-account')?.after(fleetCard);
        if(line&&stopPattern){
            attachLineWorkspaces(container,stopPattern.stationsOnLine.map(station=>({label:String(station.properties.name),use:event=>{
                if(station.id===undefined||!map)return;
                const owner=map,revision=simulationRevision,request={};
                pendingServiceStopFit=request;
                const source=event.currentTarget;
                const ownsFocus=event.isTrusted&&event.detail===0&&source instanceof HTMLButtonElement&&
                    panelOpen&&leftPanelMode==='route-details'&&selectedLineId===line.id&&container.contains(source)&&
                    document.activeElement===source&&visibleLayerControl(source)&&getComputedStyle(source).visibility==='visible';
                if(!stationsToggle.checked){stationsToggle.checked=true;handleLayerToggle();}
                selectStationForInspection(station.id);
                setLeftPanelMode('station-details');renderStationDetails();
                const active=document.activeElement;
                if(ownsFocus&&panelOpen&&leftPanelMode==='station-details'&&selectedStationId===station.id&&
                    (active===null||active===document.body||active===source)){
                    const heading=stationDetailsPanel.querySelector<HTMLElement>('[data-station-heading]');
                    if(heading&&visibleLayerControl(heading)&&getComputedStyle(heading).visibility==='visible')
                        heading.focus({preventScroll:true});
                }
                const [lng,lat]=station.geometry.coordinates;const phone=matchMedia('(max-width:700px)').matches;
                const requestedView=captureMapView(owner);
                requestAnimationFrame(()=>{
                    // A queued fit belongs to this scene and stop, not a newer workspace.
                    const ownsFit=()=>pendingServiceStopFit===request&&map===owner&&simulationRevision===revision&&
                        panelOpen&&leftPanelMode==='station-details'&&mode==='none'&&selectedStationId===station.id&&
                        stations.features.includes(station);
                    if(!ownsFit())return;
                    const currentView=requestedView?captureMapView(owner):null;
                    if(requestedView&&currentView&&!sameHandoffCamera(requestedView,currentView)){
                        if(pendingServiceStopFit===request)pendingServiceStopFit=null;
                        return;
                    }
                    owner.resize?.();
                    if(!ownsFit())return;
                    pendingServiceStopFit=null;
                    owner.fitBounds(new maplibregl.LngLatBounds([lng-.01,lat-.007],[lng+.01,lat+.007]),{padding:phone?{top:60,bottom:255,left:32,right:30}:{top:90,bottom:105,left:385,right:48},duration:0,retainPadding:false,maxZoom:15});
                });
            }})),line.properties.color);
        }
        const ridershipToggle=container.querySelector<HTMLButtonElement>('[data-map-ridership]');
        if(ridershipToggle)ridershipToggle.onclick=()=>{
            mapRidership=!mapRidership;mapQueueSignature='';
            ridershipToggle.textContent=mapRidership?'Hide ridership map':'Show ridership map';
            ridershipToggle.setAttribute('aria-pressed',String(mapRidership));
            updateRidershipVisibility();renderRouteDetailsPanel();
        };
        const farePicker=container.querySelector<HTMLSelectElement>('[data-fare-policy]');
        if(farePicker)farePicker.onchange=()=>{
            const cents=fareCents(Number(farePicker.value));
            if(!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE){
                if(pendingSandboxFare?.owner!==simulationWorker||pendingSandboxFare?.revision!==simulationRevision)
                    pendingSandboxFare={owner:simulationWorker,revision:simulationRevision,choices:[]};
                pendingSandboxFare.choices.push(cents);
                sandboxFareSaveFailure=undefined;
                renderSandboxFareSaveFailure(container);
            }
            simulationWorker.postMessage({type:'SET_FARE',payload:{cents}});
            invalidateTrip();
        };
        const picker = container.querySelector<HTMLSelectElement>('select[aria-label="Choose a line"]');
        if (picker) picker.onchange = () => {
            if(!panelOpen||leftPanelMode!=='route-details'||container!==routeDetailsPanel||!picker.isConnected||
                container.querySelector('select[aria-label="Choose a line"]')!==picker)return;
            const id=picker.value?Number(picker.value):null;
            if(id!==null&&!lines.features.some(line=>line.id===id))return;
            const restore=document.activeElement===picker;
            setSelectedLine(id,false,'chooser');
            if(restore)container.querySelector<HTMLSelectElement>('.route-chooser select')?.focus({preventScroll:true});
        };
        const expressAction=container.querySelector<HTMLButtonElement>('button[data-express-action]');
        if(line&&expressAction)expressAction.onclick=()=>{
            const current=currentService();
            if(!current||expressAction.disabled||Boolean(current.properties.sharedWith)!==displayedExpress)return;
            if(displayedExpress)removeExpress(current);else createExpress(current);
        };
        const intervalPicker=container.querySelector<HTMLSelectElement>('select[aria-label="Departure interval"]');
        if(intervalPicker&&line)intervalPicker.onchange=event=>{
            const current=currentService();
            if(!current||intervalPicker.disabled)return;
            const interval=Number(intervalPicker.value);
            // A native selection changes before onchange; do not leave a refused choice displayed.
            if(CAREER_MODE&&(pendingCareerStop||pendingCareerTrack)&&current===line&&
                displayedRevision===simulationRevision&&panelOpen&&leftPanelMode==='route-details'&&
                container===routeDetailsPanel&&intervalPicker.isConnected&&
                container.querySelector('select[aria-label="Departure interval"]')===intervalPicker)
                intervalPicker.value=String(departureInterval(current.properties.interval));
            const nextReplay=ARL_MODE&&arlState.done;
            if(nextReplay&&(!ownsReplaySetup(event,intervalPicker,current)||!currentEndedArlTimetable(current)||
                !INTERVAL_OPTIONS.some(option=>String(option)===intervalPicker.value))){
                intervalPicker.value=String(departureInterval(current.properties.interval));return;
            }
            changeInterval(current,interval,nextReplay);
        };
        for (const btn of container.querySelectorAll<HTMLButtonElement>('button[data-fleet]')) {
            btn.onclick=event=>{
                const current=currentService();
                if(!current||btn.disabled)return;
                changeFleet(current,Number(btn.dataset.fleet),ARL_MODE&&arlState.done&&ownsReplaySetup(event,btn,current));
            };
        }
    }
    const liveReadout=renderLiveInspector();
    const setAccountText=(selector:string,value:string)=>{
        const target=container.querySelector(selector);
        if(target&&target.textContent!==value)target.textContent=value;
    };
    setAccountText('[data-station-overhead]',formatLedger(stationOverhead));
    if(line){
        const account=lineAccounts[String(line.id)]??emptyLineAccount();
        const net=account.revenue+account.support-account.movement-account.crew;
        setAccountText('[data-line-support]',formatLedger(account.support));
        setAccountText('[data-line-revenue]',formatLedger(account.revenue));
        setAccountText('[data-line-movement]',formatLedger(account.movement));
        setAccountText('[data-line-crew]',formatLedger(account.crew));
        setAccountText('[data-line-paid]',formatNumber(account.paidTrips));
        setAccountText('[data-line-net]',formatLedger(net,true));
        const netText=container.querySelector<HTMLElement>('[data-line-net]');
        if(netText)netText.dataset.sign=net<0?'negative':net>0?'positive':'neutral';
    }
    if(!RUSH_MODE&&!ARL_MODE){
        renderFareComparison(container);
        if(!CAREER_MODE)renderSandboxFareSaveFailure(container);
        const catchment=catchmentDemand;
        const note=catchment.attempts?
            `${formatNumber(catchment.rail)} of ${formatNumber(catchment.attempts)} trips near ${catchment.stops} served stops chose rail.`:
            NYC_MODE?(nycConnectedChoices?'New York City · Census job pairs with mapped travel alternatives where covered.':'New York City · Census job pairs; local access and driving are estimated.'):(''+(catchment.source==='unavailable'?'Mapped passenger data is unavailable.':catchment.source==='loading'?'Loading mapped buildings and walks…':'Build near mapped homes and destinations to attract riders.'));
        setAccountText('[data-local-demand]',note);
        const total=sandboxModes.rail+sandboxModes.car+sandboxModes.walk;
        for(const key of ['rail','car','walk'] as const){
            const percent=total?sandboxModes[key]/total*100:0;
            const bar=container.querySelector<HTMLElement>(`[data-mode-bar="${key}"]`);
            const label=container.querySelector<HTMLElement>(`[data-mode-value="${key}"]`);
            if(bar)bar.style.width=percent.toFixed(1)+'%';
            if(label)label.textContent=total?percent.toFixed(0)+'%':'—';
        }
    }
    const fit=container.querySelector<HTMLButtonElement>('[data-fit-city]');
    if(fit)fit.onclick=()=>{
        if(!panelOpen||leftPanelMode!=='route-details'||!fit.isConnected)return;
        // Judge availability when pressed, before a style load or fallback can win the frame.
        if(!fitServiceOnMap('activation'))return;
        const renderer=map,source=renderer?.getSource('lines'),generation=mapGeneration;
        if(!renderer||!source){fitServiceOnMap('owner-lost');return;}
        const route=selectedLineId,revision=simulationRevision,context=stationService;
        requestAnimationFrame(()=>{
            // A queued click owns this visible Service control, not whatever
            // route or workspace replaced it by the time layout is ready.
            if(!panelOpen||leftPanelMode!=='route-details'||route!==selectedLineId||
                revision!==simulationRevision||context!==stationService||!fit.isConnected||
                container.querySelector('[data-fit-city]')!==fit)return;
            // A failed Street constructor can advance its attempt generation without
            // replacing the still-ready Canvas or its source.
            const retainedCanvas=renderer instanceof SchematicMap&&uiContainer.dataset.mapReady==='true';
            if(map!==renderer||renderer.getSource('lines')!==source||generation!==mapGeneration&&!retainedCanvas){
                fitServiceOnMap('owner-lost');return;
            }
            fitServiceOnMap();
        });
    };
    updateFundingDisplay();
    if (!line||!stopPattern) {restoreServiceFocus();return;}
    const {localStops,stationsOnLine}=stopPattern;
    const count = fleetSize(line.properties.fleet);
    const observedService=serviceCounts[String(line.id)];
    const running=observedService??{active:0,retiring:0};
    const sandboxCrew=ordinarySandbox
        ? sandboxCrewReadout(simulationRevision,confirmedServiceRevision,observedService,formatNumber) : null;
    const activeLine = stationsOnLine.length >= 2;
    const setText = (selector: string, text: string) => {
        const element = container.querySelector(selector);
        if (element && element.textContent !== text) element.textContent = text;
    };
    const expressAction=container.querySelector<HTMLButtonElement>('button[data-express-action]')!;
    expressAction.hidden=ARL_MODE;
    const addUnavailable=!line.properties.sharedWith&&(localStops.length<3||lines.features.some(f=>f.properties.sharedWith===line.id));
    const expressAtLayoutLimit=ordinarySandbox&&!line.properties.sharedWith&&!addUnavailable&&lines.features.length+stations.features.length>=1000;
    expressAction.disabled=addUnavailable||expressAtLayoutLimit||unsupportedExpressParent;
    const warnExpressAdd=ordinarySandbox&&!line.properties.sharedWith&&!expressAction.disabled&&
        (isPlaying||(confirmedServiceRevision>=0&&serviceScheduleFeedback.hasLayoutObservation(simulationRevision)&&
            Object.values(serviceCounts).some(service=>service.active>0)));
    const addContext=expressAtLayoutLimit?' The layout has reached its 1,000-item limit. Make room to add express.':
        warnExpressAdd?' Adding express clears any waiting or onboard riders across all lines. Press Run to restart trains.':
        ordinarySandbox?'':' Adding express pauses and restarts trains.';
    setText('[data-service-pattern]',ARL_MODE?'Fixed historical route · trains stop at every station.':
        unsupportedExpressParent?(line.id===0?'Local · Express can’t be saved on Line 0.':
            'Local · This line ID is outside the range for saved express services.'):line.properties.sharedWith?(localStops.length>2
        ? `Nonstop · bypasses ${localStops.length-2} · shares Line ${line.properties.sharedWith} rails`
        : 'Shared rails · no intermediate stops remain')
        : localStops.length<3?'Local · connect three stops to add express':'Local · stops everywhere.'+addContext);
    setText('[data-fleet-target]', activeLine ? String(count) : '—');
    const present=serviceScheduleFeedback.hasLayoutObservation(simulationRevision)?observedService:undefined;
    setText('[data-fleet-live]', !activeLine ? 'Connect two stations to dispatch.' : !present?'—':
        `${present.active} train${present.active===1?'':'s'} present${present.retiring ? ` · ${present.retiring} withdrawing` : ''}${isPlaying ? '' : ' · paused'}`);
    const rushSetupLocked=RUSH_MODE&&rushStarted;
    const rushTrainShortfall=RUSH_MODE?TRAIN_PURCHASE-simulationProgress.budget:0;
    const rushSetupNotice=!activeLine?'':rushSetupLocked?'Train and departure settings unlock in the next Rush Hour setup.':
        rushTrainShortfall>0&&count<MAX_FLEET
            ?`Another train costs ${formatCurrency(TRAIN_PURCHASE)}. ${rushTrainShortfall<.005?'Less than $0.01 short.':formatLedger(rushTrainShortfall)+' short.'}`:'';
    const fleetNotice=sandboxCrew?(activeLine?sandboxCrew.message:''):(running.retiring?fleetChangeMessage:'');
    const rushRemovalNotice=RUSH_MODE&&activeLine&&!rushSetupLocked&&count>1
        ?`Removing a train doesn’t refund its purchase. Adding one again costs ${formatCurrency(TRAIN_PURCHASE)}.`:'';
    const endedReplay=ARL_MODE&&arlState.done,archived=endedReplay?currentEndedArlTimetable(line):null;
    setText('[data-fleet-message]', endedReplay?endedArlFleetMessage(line,!!archived):
        [rushSetupNotice,rushRemovalNotice,fleetNotice].filter(Boolean).join(' '));
    const interval=departureInterval(line.properties.interval);
    const servicePicker=container.querySelector<HTMLSelectElement>('select[aria-label="Departure interval"]')!;
    servicePicker.disabled=!activeLine||rushSetupLocked||endedReplay&&!archived;
    let targetHeadway='—';
    if(activeLine){
        if(interval)targetHeadway=formatJourneyTime(interval);
        else{
            const len=line.geometry.coordinates.reduce((sum,p,i,pts)=>i===0?0:sum+turfDistance(pts[i-1],p),0);
            targetHeadway='Auto · '+formatJourneyTime(estimatedHeadway(len,stationsOnLine.length,count));
        }
    }
    setText('[data-headway]',targetHeadway);
    const feedback=serviceScheduleFeedback.state(simulationRevision,line.id);
    if(CAREER_MODE){
        const note=container.querySelector<HTMLElement>('#career-interval-save');
        if(note){
            const failure=!servicePicker.disabled&&line.id!==undefined?serviceScheduleFeedback.saveFailure(simulationRevision,line.id,interval):undefined;
            const text=failure==='updated-elsewhere'?'The departure interval changed here, but this tab did not save it because another tab updated this Career save.':
                failure==='too-large'?'The departure interval changed here, but the layout was too large to save.':
                failure==='unavailable'?'The departure interval changed here, but this save failed. Keep this tab open.':'';
            const hidden=!text;
            if(note.hidden!==hidden)note.hidden=hidden;
            if(note.textContent!==text)note.textContent=text;
        }
    }
    const liveTimetableKnown=feedback==='current'&&observedService!==undefined;
    const timetableKnown=endedReplay?!!archived:liveTimetableKnown,measured=endedReplay?archived:running;
    const waiting=feedback==='schedule-pending'?'Updating timetable…':'Waiting for current service data.';
    setText('[data-measured-headway]',!timetableKnown||measured?.headway==null?'—':formatJourneyTime(measured.headway));
    setText('[data-platform-wait]',!timetableKnown||measured?.platformWait==null?'—':formatJourneyTime(measured.platformWait));
    const signalMessage=liveTimetableKnown&&(running.signalSeconds||running.signalHeld||running.runningLimited)?
        'Shared track: '+formatNumber(running.signalHeld??0)+' held at terminals · '+formatNumber(running.runningLimited??0)+' slowed behind trains. Total wait at terminal signals across trains: '+formatNumber(running.signalSeconds??0)+' s.':'';
    setText('[data-slot-summary]',endedReplay?(archived?endedArlTimetableSummary(archived):
        'Final timetable unavailable. Choose Replay same morning to set departures.'):
        timetableKnown?terminalSummary(interval,running.missed,running.dispatchReliability,formatNumber):waiting);
    setText('[data-signal-summary]',signalMessage);
    const signalRow=container.querySelector<HTMLElement>('[data-signal-summary]')!;
    signalRow.hidden=!signalMessage;
    const log=container.querySelector<HTMLElement>('[data-departures]')!;
    const departs=timetableKnown?(measured?.recent??[]).slice().reverse():[];
    const rowsLog=departs.map(d=>{
        const time=[Math.floor(d.at/3600)%24,Math.floor(d.at/60)%60,Math.floor(d.at%60)].map(n=>String(n).padStart(2,'0')).join(':');
        const name=stations.features.find(s=>s.id===d.stationId)?.properties.name??'Terminal';
        const timing=departureTiming(d.scheduleDelaySeconds);
        return `<p class="departure-row"><time>${time}</time><span>${escapeHtml(name)}${timing?' · '+timing:''}</span></p>`;
    }).join('')||`<p class="mode-hint">${endedReplay?(archived?'No terminal departures in the last timetable window.':'Final departures unavailable.'):
        timetableKnown?'No terminal departures measured yet.':waiting}</p>`;
    if(log.dataset.rendered!==rowsLog){log.innerHTML=rowsLog;log.dataset.rendered=rowsLog;}

    const plannedCrewRate=CAREER_MODE?CAREER_RULES.trainCentsPerHour/100*CAREER_RULES.multiplier:TRAIN_CREW_PER_HOUR;
    setText('[data-fleet-cost]', !activeLine?'—':sandboxCrew?.rate??('$'+formatNumber(count*plannedCrewRate)));
    setText('[data-line-riders]',lineRidership===null?'—':formatNumber(lineRidership[String(line.id)] ?? 0));
    if(mapRidership)publishServiceRidership(line,stationsOnLine);
    container.querySelector<HTMLButtonElement>('button[data-fleet="-1"]')!.disabled = !activeLine || rushSetupLocked || count <= 1;
    container.querySelector<HTMLButtonElement>('button[data-fleet="1"]')!.disabled = !activeLine || rushSetupLocked || count >= MAX_FLEET || rushTrainShortfall>0;
    renderServiceQueues(container,stationsOnLine);
    restoreServiceFocus();
    return liveReadout;
}
function serviceStopIndex(){
    // Imported layouts can contain co-located platforms. Use the Worker's
    // numeric-id enumeration and first exact anchor, not the last saved record.
    const stationsById:Record<string,Feature<Point>>=Object.create(null);
    for(const station of stations.features)stationsById[station.properties.id]=station;
    const anchors=indexTrackStops(Object.values(stationsById).map(s=>({id:s.properties.id,coords:s.geometry.coordinates})));
    return {stationsById,anchors};
}
function serviceStopPattern(line:Feature<LineString>,{stationsById,anchors}=serviceStopIndex()){
    const localStops:Feature<Point>[]=[];
    const seen=new Set<number|string>();
    for(const [lng,lat] of line.geometry.coordinates){
        const anchor=anchors.get(lng+','+lat);
        if(!anchor||seen.has(anchor.id))continue;
        seen.add(anchor.id);
        localStops.push(stationsById[anchor.id]);
    }
    const stationsOnLine=Number.isInteger(line.properties.sharedWith)&&localStops.length>=3?
        [localStops[0],localStops[localStops.length-1]]:localStops;
    return {localStops,stationsOnLine};
}
function publishServiceRidership(line:Feature<LineString>,stationsOnLine:Feature<Point>[]){
    const counts=inspectorTelemetry?.line?.id===line.id?inspectorTelemetry.line.byStation:{};
    const countAt=(id:string|number)=>{const c=counts[String(id)];return c?c.boarded+c.alighted:0;};
    const mapQueues = stationsOnLine.map(s => [s.id,countAt(s.id!)]);
    const mapSignature = JSON.stringify([line.id,mapQueues]);
    if (mapSignature !== mapQueueSignature) {
        mapQueueSignature = mapSignature;
        updateDataSource('station-ridership-labels', {
            type:'FeatureCollection',
            features:stationsOnLine.filter(s=>countAt(s.id!)>0).map(s => ({type:'Feature',geometry:s.geometry,
                properties:{riders:countAt(s.id!),ridership:new Intl.NumberFormat('en-US',{notation:'compact'}).format(countAt(s.id!))}}))
        });
    }
}
function renderServiceQueues(container:HTMLElement,stops:Feature<Point>[]){
    const queues=container.querySelector('[data-queues]')!;
    const current=currentStationQueues();
    const pending=stops.length&&!current?'<p class="mode-hint">Waiting counts update when the simulation runs.</p>':'';
    const rows=pending+(stops.map(s=>{
        const waiting=current?`<span>${formatNumber(current[String(s.id)]??0)} waiting</span>`:'';
        return `<div class="list-item"><span>${escapeHtml(s.properties.name)}</span>${waiting}</div>`;
    }).join('')||'<p class="mode-hint">No connected stations yet.</p>');
    if(queues.getAttribute('data-rendered')!==rows){
        queues.innerHTML=rows;
        queues.setAttribute('data-rendered',rows);
    }
}

let cohortMapRequest=0,cohortOverlayActive=false;
function eraseCohortOverlay(){
    cohortMapRequest--;cohortOverlayActive=false;activeCohortMap=null;
    if(map?.getLayer('demand-bubbles'))map.setLayoutProperty('demand-bubbles','visibility',demandToggle?.checked?'visible':'none');
    for(const id of ['journey-road','journey-route','journey-walk','journey-full-walk','journey-points'])
        updateDataSource(id,{type:'FeatureCollection',features:[]});
}
type CohortMapMode='rail'|'car'|'walk';
const cohortMapModes={
    rail:{reply:'JOURNEY_PLAN_RESULT',layers:['journey-route','journey-walk']},
    car:{reply:'DRIVE_PLAN_RESULT',layers:['journey-road']},
    walk:{reply:'FULL_WALK_RESULT',layers:['journey-full-walk']}
} as const;
type CohortMapSources=[string,FeatureCollection<Point|LineString>][];
type CohortMapOwner={
    city:string;request:number;selection:number;kind:CohortMapMode;points:[number[],number[]];reverse:boolean;
    network:number;dispatch:number;checking:boolean;renderer:'original'|'replacing'|'restored';
    transfer?:{sources:CohortMapSources;reply?:{type:string;payload:any}};
};
let activeCohortMap:CohortMapOwner|null=null;
function validCohortPin(point:unknown):point is number[]{
    return Array.isArray(point)&&point.length===2&&point.every(Number.isFinite)&&Math.abs(point[0])<=180&&Math.abs(point[1])<=90;
}
function ownedCohortMap(){
    const owner=activeCohortMap;
    if(leftPanelMode!=='demand-details'||!panelOpen||!cohortOverlayActive||nycDemandState!=='ready'||!owner||owner.city!==ACTIVE_CITY||
        owner.selection!==cohortRequest||owner.request!==cohortMapRequest||
        owner.kind==='rail'&&(owner.network!==simulationRevision||owner.dispatch!==dispatchRevision))return null;
    return owner;
}
function rememberDrawnCohortMap(){
    const owner=ownedCohortMap();
    if(!owner){if(activeCohortMap)activeCohortMap.transfer=undefined;return;}
    if(!map?.getSource('journey-points'))return; // The old renderer has already gone; keep the held transfer.
    owner.transfer=undefined;owner.renderer='replacing';
    const read=(id:string):FeatureCollection<Point|LineString>|null=>{
        const layer=map.getLayer(id),source=map.getSource(id);
        if(!layer||!source)return null;
        if((map instanceof SchematicMap?layer.layout?.visibility:map.getLayoutProperty(id,'visibility'))==='none')return null;
        const data=source.data??source.serialize?.()?.data;
        return data?.type==='FeatureCollection'&&Array.isArray(data.features)?data:null;
    };
    try{
        const pins=read('journey-points');
        if(!pins||pins.features.length!==2||!pins.features.every((f,i)=>{
            const coords=f?.geometry?.coordinates;
            return f?.geometry?.type==='Point'&&validCohortPin(coords)&&coords.every((n,j)=>n===owner.points[i][j])&&
                f.properties?.type===(i===0?'origin':'destination')&&f.properties?.cohort===(owner.reverse===(i===0)?'Work':'Home');
        }))return;
        const sources:CohortMapSources=[['journey-points',pins]];
        if(!owner.checking)for(const id of cohortMapModes[owner.kind].layers){
            const data=read(id);
            if(!data?.features.length)continue;
            if(!data.features.every(f=>f?.geometry?.type==='LineString'&&Array.isArray(f.geometry.coordinates)&&
                f.geometry.coordinates.length>=2&&f.geometry.coordinates.every(validCohortPin)&&
                (owner.kind==='rail'||f.properties?.cohort===true)))return;
            sources.push([id,data]);
        }
        owner.transfer={sources};
    }catch{} // An unreadable renderer/source is not a reason to invent a path or new request.
}
function restoreDrawnCohortMap(){
    const owner=activeCohortMap;
    if(!owner||owner.renderer!=='replacing')return;
    const transfer=owner.transfer;owner.transfer=undefined;
    if(ownedCohortMap()!==owner)return;
    if(!transfer){
        const status=demandDetailsPanel.querySelector('[data-cohort-overlay]');
        if(status)status.textContent='Select a travel mode again to show its path on this map.';
        return;
    }
    owner.renderer='restored';
    for(const [id,data] of transfer.sources)updateDataSource(id,data);
    if(transfer.reply)receiveCohortPath(transfer.reply.type,transfer.reply.payload);
}
function drawCohortOverlay(data:CohortInspector,mode:CohortMapMode){
    eraseCohortOverlay();
    if(data.home.id===data.work?.id)return;
    const request=cohortMapRequest;cohortOverlayActive=true;
    if(map?.getLayer('demand-bubbles'))map.setLayoutProperty('demand-bubbles','visibility','none');
    const status=demandDetailsPanel.querySelector('[data-cohort-overlay]');
    if(status)status.textContent='Finding a connected path…';
    const origin=data.origin,destination=data.destination;
    if(NYC_MODE&&data.work&&validCohortPin(origin)&&validCohortPin(destination))activeCohortMap={city:ACTIVE_CITY,
        request,selection:cohortRequest,kind:mode,points:[origin.slice(),destination.slice()],reverse:!!data.reverse,
        network:simulationRevision,dispatch:dispatchRevision,checking:true,renderer:'original'};
    updateDataSource('journey-points',{type:'FeatureCollection',features:[
        {type:'Feature',geometry:{type:'Point',coordinates:origin},properties:{type:'origin',cohort:data.reverse?'Work':'Home'}},
        {type:'Feature',geometry:{type:'Point',coordinates:destination},properties:{type:'destination',cohort:data.reverse?'Home':'Work'}}
    ]});
    if(map?.fitBounds&&validCohortPin(origin)&&validCohortPin(destination)){
        const bounds=new maplibregl.LngLatBounds();
        bounds.extend(origin as [number,number]).extend(destination as [number,number]);
        const small=matchMedia('(max-width:700px)').matches;
        const padding=small?{top:55,left:23,right:55,bottom:330}:{top:70,left:(leftPanelContainer.offsetWidth||285)+42,right:65,bottom:125};
        map.fitBounds(bounds,{padding,duration:0,retainPadding:false,maxZoom:14.3});
    }
    simulationWorker.postMessage({type:mode==='car'?'PLAN_DRIVE':mode==='walk'?'PLAN_FULL_WALK':'PLAN_JOURNEY',payload:{request,origin,destination}});
}
function receiveCohortPath(type:string,payload:any){
    if(payload.request!==cohortMapRequest||leftPanelMode!=='demand-details'||!panelOpen)return;
    const status=demandDetailsPanel.querySelector('[data-cohort-overlay]');
    const active=activeCohortMap,owner=ownedCohortMap();
    if(active){
        if(type!==cohortMapModes[active.kind].reply||!active.checking)return;
        if(owner!==active){
            if(type==='JOURNEY_PLAN_RESULT'&&payload.stale&&active.selection===cohortRequest&&status)
                status.textContent='Service changed while checking. Select Transit to try again.';
            return;
        }
        // The reply can settle during removal; accept it only with still-owned painted pins.
        if(active.renderer==='replacing'){
            if(active.transfer)active.transfer.reply??={type,payload};
            return;
        }
        active.checking=false;
    }
    if(type==='JOURNEY_PLAN_RESULT'){
        if(payload.stale){if(status)status.textContent='Service changed while checking. Select Transit to try again.';return;}
        if(payload.route){showJourneyOnMap(payload.route,payload.walkAccess??[]);if(status)status.textContent='Transit path shown · simulated service.';}
        else if(status)status.textContent='No connected transit path in this network.';
        return;
    }
    const drive=type==='DRIVE_PLAN_RESULT',route=drive?payload.road:payload.walk;
    if(route?.state!=='routed'||route.coords.length<2){
        if(status)status.textContent=route?.state==='disconnected'?'No connected mapped path.':'Outside mapped path coverage.';
        return;
    }
    updateDataSource(drive?'journey-road':'journey-full-walk',{type:'FeatureCollection',features:[{type:'Feature',
        geometry:{type:'LineString',coordinates:route.coords},properties:{cohort:true}}]});
    if(map?.fitBounds&&owner?.renderer!=='restored'){
        const bounds=new maplibregl.LngLatBounds();
        route.coords.forEach((coords:number[])=>bounds.extend(coords as [number,number]));
        const small=matchMedia('(max-width:700px)').matches;
        const padding=small?{top:65,left:25,right:55,bottom:295}:{top:78,left:(leftPanelContainer.offsetWidth||285)+45,right:65,bottom:125};
        map.fitBounds(bounds,{padding,duration:0,retainPadding:false,maxZoom:14.5});
    }
    if(status)status.textContent=drive?'Mapped driving path shown.':'Mapped walking path shown.';
}
let cohortRequest=0;
let cohortRequestRevision:number|undefined;
function requestCohort(coords:number[],homeId?:string,workId?:string,reverse?:boolean){
    cohortRequestRevision=simulationRevision;
    simulationWorker.postMessage({type:'GET_NYC_COHORT',payload:{coords,homeId,workId,reverse,request:++cohortRequest}});
}
function receiveNycCohort(payload:{request:number;revision?:number;plannedAt?:number;cohort?:CohortInspector|null}){
    if(!NYC_MODE||!panelOpen||leftPanelMode!=='demand-details'||payload.request!==cohortRequest||
        cohortRequestRevision!==simulationRevision||
        (payload.revision!==undefined&&payload.revision!==simulationRevision))return;
    // Only the Worker that evaluated this current result can date its estimate.
    showCohort(payload.cohort?{...payload.cohort,plannedAt:payload.revision===simulationRevision?payload.plannedAt:undefined}:null);
}
function showCohort(data:CohortInspector|null){
    eraseCohortOverlay();
    renderCohortInspector(demandDetailsPanel,data,{
        select:(work,reverse)=>{if(data)requestCohort(data.home.coords,data.home.id,work,reverse);},
        overlay:mode=>{if(data)drawCohortOverlay(data,mode);},
        plan:(from,to,event)=>{
            const source=demandDetailsPanel.querySelector<HTMLButtonElement>('[data-cohort-journey]');
            const owned=NYC_MODE&&!RUSH_MODE&&!ARL_MODE&&panelOpen&&leftPanelMode==='demand-details'&&
                source&&event?.isTrusted&&event.detail===0&&event.currentTarget===source&&document.activeElement===source&&
                visibleLayerControl(source)&&getComputedStyle(source).visibility==='visible';
            clearJourney();
            journeyOrigin={type:'Point',coordinates:[...from]};
            journeyDestination={type:'Point',coordinates:[...to]};
            const pair=owned?groundComparisonPair():undefined,request=journeyRequest;
            setLeftPanelMode('journey-planner');planJourney();renderJourneyPlannerPanel();
            if(!owned||!pair||!panelOpen||leftPanelMode!=='journey-planner'||journeyRequest!==request+1||
                !tripChecking||groundComparisonPair()!==pair||visibleLayerControl(source)||
                document.querySelector('dialog[open],.modal-backdrop[style*="flex"]'))return;
            const active=document.activeElement;
            if(active&&active!==source&&active!==document.body)return;
            const target=journeyPlannerPanel.querySelector<HTMLButtonElement>('#set-origin-btn');
            if(target&&visibleLayerControl(target)&&getComputedStyle(target).visibility==='visible')target.focus({preventScroll:true});
        }
    });
    if(data&&data.home.id!==data.work?.id){
        const defaultMode=data.driveMeters?'car':data.railSeconds?'rail':'walk';
        demandDetailsPanel.querySelector<HTMLButtonElement>('[data-cohort-mode='+defaultMode+']')?.click();
    }
}
function receiveBangkokDemandDetails(worker:Worker,payload:any){
    const current=pendingBangkokDemand;
    if(NYC_MODE||!current||current.request!==payload?.request||current.revision!==payload.revision||
        current.worker!==worker||worker!==simulationWorker)return;
    pendingBangkokDemand=null;
    if(ordinaryResetComplete||current.revision!==simulationRevision||
        current.scene!==map||!current.source||map.getSource('demand-grid')!==current.source||
        current.point!==selectedDemandPointCoords||mode!=='none'||!demandToggle.checked||
        !panelOpen||leftPanelMode!=='demand-details'||current.panel!==demandDetailsPanel||
        !visibleLayerControl(current.panel)||getComputedStyle(current.panel).visibility!=='visible')return;
    renderDemandDetailsPanel(payload);
}

function renderDemandDetailsPanel(details: any) {
    const container = demandDetailsPanel;
    const { nearbyStations, hourlyDistribution } = details;
    const district=details.district as DistrictPopulation|null;
    const total = hourlyDistribution.reduce((sum: number, val: number) => sum + val, 0);
    const peakIndex = hourlyDistribution.indexOf(Math.max(...hourlyDistribution));
    const peak = String(Math.max(0, peakIndex) * 2).padStart(2, '0');
    
    const nearbyStationsHtml = nearbyStations.map((s: any) => `
        <div class="list-item">
            <span>🚉 ${escapeHtml(s.name)}</span>
            <span>${(s.distance/1000).toFixed(2)} km straight-line</span>
        </div>
    `).join('');

    const createChartHtml = (data: number[], title: string) => {
        const maxVal = Math.max(1, ...data);
        const bars = data.map((val, i) => {
            const hour = String(i * 2).padStart(2, '0');
            return `<div class="bar-wrapper" title="${hour}:00"><div class="bar" style="height: ${ (val / maxVal) * 100}%"></div></div>`;
        }).join('');
        return `
            <h4>${title}</h4>
            <div class="bar-chart">${bars}</div>
            <div class="chart-labels"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span></div>
        `;
    };

    container.innerHTML = `
        <h3>${district?escapeHtml(district.name):'Demand point'}</h3>
        ${details.nearestRoad?`<p class="mode-hint" data-nearby-road>Mapped road: ${escapeHtml(details.nearestRoad)}</p>`:''}
        ${district?`<div class="ledger-inline district-population"><span>${POPULATION_YEAR} registered Thai residents</span>
            <strong data-resident-count>${formatNumber(district.registeredThai)}</strong></div>
            <p class="mode-hint">Official district count. <a href="${BMA_POPULATION_SOURCE}" target="_blank" rel="noopener noreferrer">BMA statistics, table 3-1</a></p>`
            :NYC_MODE?'<p class="mode-hint">Census job pairs are grouped by tract. Walks and trip times are modeled.</p>':'<p class="mode-hint">No BMA district population for this point.</p>'}
        <p class="mode-hint">${total?'Baseline demand only. These scores are not trip counts or live service forecasts.':'Tap a demand circle for estimated local trips.'}</p>
        ${total?`<div class="list-item"><span>Baseline demand score</span><strong>${formatNumber(total)}</strong></div>
        <div class="list-item"><span>First peak window starts</span><strong>${peak}:00</strong></div>
        ${createChartHtml(hourlyDistribution, 'Relative demand by time of day')}`:''}
        <h4>Nearby Stations</h4>
        <div class="list-container">${nearbyStationsHtml}</div>
    `;
}

function formatJourneyTime(seconds:number) {
    const rounded=Math.round(seconds);
    return rounded<60?`${rounded}s`:`${Math.floor(rounded/60)}m ${String(rounded%60).padStart(2,'0')}s`;
}
function formatBoardingClock(seconds:number) {
    const hour=Math.floor(seconds/3600)%24,minute=Math.floor(seconds/60)%60,second=Math.floor(seconds)%60;
    return [hour,minute,second].map(n=>String(n).padStart(2,'0')).join(':');
}
function hasDrawableJourneyPath(coords:readonly (readonly number[])[]){
    const first=coords[0];
    return !!first&&coords.some(([lng,lat])=>lng!==first[0]||lat!==first[1]);
}
function renderJourneyPlannerPanel() {
    const container=journeyPlannerPanel;
    // Repaint only the same focused Refresh/checking control; a later focus is the player's.
    const focusOwner=tripRefreshFocus;
    const refreshFrom=panelOpen&&leftPanelMode==='journey-planner'&&focusOwner&&
        document.activeElement===focusOwner.node&&visibleLayerControl(focusOwner.node)&&
        getComputedStyle(focusOwner.node).visibility==='visible'?focusOwner.node:null;
    tripRefreshFocus=null;
    const comparisonFocus=panelOpen&&leftPanelMode==='journey-planner'?focusedJourneyComparison():undefined;
    const at=(point:Point|null)=>stations.features.find(s=>point&&s.geometry.coordinates.every((c,i)=>c===point.coordinates[i]));
    const originText=at(journeyOrigin)?.properties.name ?? (journeyOrigin?'Selected on map':'Pick origin on map');
    const destText=at(journeyDestination)?.properties.name ?? (journeyDestination?'Selected on map':'Pick destination on map');
    const hasBoth=!!(journeyOrigin&&journeyDestination);
    let resultHtml=`<div class="placeholder" ${tripChecking?'data-trip-checking tabindex="-1" role="status"':''}>${hasBoth?'Finding a route…':'Pick where the trip starts and ends.'}</div>`;
    if(hasBoth&&tripNeedsRefresh)resultHtml=`<div class="placeholder" role="status" data-trip-refresh ${tripChecking?'data-trip-checking tabindex="-1"':''}>
      ${tripChecking?'Service changed. Checking this trip again…':'Service changed. Recheck this trip for current timings.'}
      ${tripChecking?'':'<button type="button" data-trip-replan>Recheck trip</button>'}</div>`;
    if(journeyResult?.reason) resultHtml=`<div class="placeholder" role="status">${escapeHtml(journeyResult.reason)}</div>`;
    if(journeyResult?.route){
        const {route}=journeyResult;
        const timing=timingExplanation(journeyResult.timingSource);
        const planned=journeyResult.plannedAt;
        const walking=(journeyResult.walkToStationTime??0)+(journeyResult.walkFromStationTime??0);
        const changes=Math.max(0,route.legs.length-1);
        const walks=journeyResult.walkAccess??[];
        const mapped=walks.some(w=>w.state==='routed'&&w.meters>0);
        const estimated=walks.some(w=>w.state==='uncovered');
        const stationName=(id:string|number)=>escapeHtml(stations.features.find(f=>f.id===id)?.properties.name??'Station '+id);
        resultHtml=`
          <div class="journey-result" data-transfers="${changes}">
            <div class="journey-summary"><strong>${formatJourneyTime(route.rideTime+route.waitTime+(route.homeWait??0)+(walking+route.transferTime))}</strong>
                <span>${changes===0?'Direct':`${changes} transfer${changes>1?'s':''}`}</span></div>
            <div class="journey-breakdown"><span>Ride ${formatJourneyTime(route.rideTime)}</span><span>Platform ${formatJourneyTime(route.waitTime)}</span>${route.homeWait?`<span>Leave later ${formatJourneyTime(route.homeWait)}</span>`:''}<span>Walk ${formatJourneyTime(walking)}</span>${route.transferTime>0?`<span>Transfer time ${formatJourneyTime(route.transferTime)}</span>`:''}</div>
            <p class="mode-hint" data-journey-age role="status"></p>
            ${timing?`<p class="mode-hint" data-journey-timing="${escapeHtml(journeyResult.timingSource)}">${timing}${typeof planned==='number'&&Number.isFinite(planned)?` Checked at ${formatBoardingClock(planned)} game time.`:''}</p>`:''}
            ${mapped||estimated?`<p class="mode-hint" data-walk-status>${mapped?'Dotted lines: mapped walks on <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>. ':''}${estimated?'Some walking distances are straight-line estimates outside mapped coverage.':''}</p>`:''}
            <ol class="itinerary-steps">${route.legs.map((leg,i)=>{
                const color=lines.features.find(l=>l.id===leg.lineId)?.properties.color;
                const badge=typeof color==='string'&&/^#[a-f0-9]{6}$/i.test(color)?color:'#83bfd4';
                const service=lines.features.find(l=>l.id===leg.lineId);
                return `<li><span class="itinerary-line" style="--line-color:${badge}">${service?.properties.sharedWith?'Express':(service&&mappedRouteBadge(service))??'Line '+escapeHtml(leg.lineId)}</span>
                <div><strong>${stationName(leg.fromStationId)} → ${stationName(leg.toStationId)}</strong>
                <small>${i?((route.legs[i-1].toStationId!==leg.fromStationId?'Transfer '+formatJourneyTime(leg.transferTime)+' · ':'Change at ')+stationName(leg.fromStationId)+' · '):''}${(leg.forecastBoarding??leg.scheduledBoarding)!==undefined?'Board ~'+formatBoardingClock((leg.forecastBoarding??leg.scheduledBoarding)!)+' · ':''}${formatJourneyTime(leg.rideTime)} ride</small></div></li>`;
            }).join('')}</ol>
            <p class="mode-hint">${route.timetableCandidates!==undefined?`Compared ${route.timetableCandidates} forecast boarding opportunities over 30 minutes at your starting station. Later starts cost less than waiting on the platform. Crowds or delays can change these times.`:timing?'':route.legs.some(l=>l.scheduledBoarding!==undefined)?'Times shown beside a leg are estimated from planned terminal slots.':'Waiting time is estimated from the fleet and service frequency.'}</p>
          </div>`;
    }
    // Road routing uses the accepted pins, not the rail planner's walking pack.
    const currentOrdinaryRoadPins=hasBoth&&!RUSH_MODE&&!ARL_MODE&&panelOpen&&leftPanelMode==='journey-planner'&&
        groundPair!==undefined&&groundPair===groundComparisonPair();
    if(hasBoth&&(currentOrdinaryRoadPins||journeyResult||driveResult!==undefined||drivePending)&&!RUSH_MODE){
        let carInfo='';
        if(driveResult?.state==='routed')carInfo=`<div class="car-plan-metric"><strong>${formatJourneyTime(driveResult.seconds)}</strong>
            <span>${(driveResult.meters/1000).toFixed(2)} km on mapped roads</span></div>
            <p>Modeled drive time between the nearest mapped road points. No live traffic or parking.</p>
            ${hasDrawableJourneyPath(driveResult.coords)?`<button type="button" data-toggle-driving aria-pressed="${driveVisible}">${driveVisible?'Hide car route':'Show car route'}</button>`
                :'<p class="mode-hint" data-graph-result-note="drive" tabindex="-1">There is no mapped road segment between these points.</p>'}`;
        else if(driveResult===null)carInfo=`<p role="status">${drivePending?'Retrying the local road graph…':'The local road graph could not be loaded.'}</p>
            <button type="button" data-compare-driving data-graph-retry="drive" aria-disabled="${drivePending}">Retry mapped driving</button>`;
        else if(driveResult!==undefined)carInfo=`<p role="status">${driveResult?.state==='uncovered'?'One point is outside the local road coverage or too far from a mapped road.':driveResult?.state==='disconnected'?'No connected car route was found in the mapped road network.':''}</p>`;
        else carInfo=`<button type="button" data-compare-driving aria-disabled="${drivePending}">${drivePending?'Finding mapped car route…':'Compare a car trip'}</button>`;
        resultHtml+=`<section class="car-plan" aria-label="Mapped driving comparison"><small>DRIVING · ${CITY.name.toUpperCase()}</small>${carInfo}</section>`;
    }
    const supportsWalkingComparison=NYC_MODE||(ACTIVE_CITY==='bangkok'&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE);
    if(hasBoth&&(journeyResult||fullWalk!==undefined||fullWalkPending)&&supportsWalkingComparison){
        let walkInfo='';
        if(fullWalk?.state==='routed'){
            const drawable=hasDrawableJourneyPath(fullWalk.coords);
            walkInfo=`<div class="car-plan-metric"><strong>${formatJourneyTime(fullWalk.meters/WALK_SPEED_MPS)}</strong>
                <span>${(fullWalk.meters/1000).toFixed(2)} km ${drawable?'on mapped paths':'estimated access'}</span></div>
                ${drawable?`<p>Estimated walking time. Only mapped connected paths are drawn.</p>
                <button type="button" data-toggle-fullwalk aria-pressed="${fullWalkVisible}">${fullWalkVisible?'Hide walking route':'Show walking route'}</button>`
                    :'<p class="mode-hint" data-graph-result-note="walk" tabindex="-1">There is no mapped walking segment between these points.</p>'}`;
        }
        else if(fullWalk===null)walkInfo=`<p role="status">${fullWalkPending?'Retrying the local walking graph…':'The walking graph could not be loaded.'}</p>
            <button type="button" data-compare-walk data-graph-retry="walk" aria-disabled="${fullWalkPending}">Retry mapped walking</button>`;
        else if(fullWalk!==undefined)walkInfo=`<p role="status">${fullWalk?.state==='uncovered'?'A point is outside the walk graph or far from a mapped path.':fullWalk?.state==='disconnected'?'No connected mapped walk under 8 km was found.':''}</p>`;
        else walkInfo=`<button type="button" data-compare-walk aria-disabled="${fullWalkPending}">${fullWalkPending?'Finding mapped walking route…':'Compare walking'}</button>`;
        resultHtml+=`<section class="car-plan walk-plan" aria-label="Mapped walking comparison"><small>WALKING · ${CITY.name.toUpperCase()}</small>${walkInfo}</section>`;
    }
    const example=demoCoordinates.every(c=>stations.features.some(s=>s.geometry.coordinates.every((n,i)=>n===c[i])));
    container.innerHTML=`
        <h3>Journey Planner</h3>
        <div class="journey-leg"><span class="leg-icon origin"></span><button id="set-origin-btn" aria-label="${journeyOrigin?'Origin: ':''}${escapeHtml(originText)}">${escapeHtml(originText)}</button><button type="button" class="sf-pick" data-pick-station="origin" aria-label="Search origin stations">Find</button></div>
        <div class="journey-leg"><span class="leg-icon dest"></span><button id="set-dest-btn" aria-label="${journeyDestination?'Destination: ':''}${escapeHtml(destText)}">${escapeHtml(destText)}</button><button type="button" class="sf-pick" data-pick-station="destination" aria-label="Search destination stations">Find</button></div>
        <div class="journey-actions">${example?'<button id="example-trip-btn" class="primary">Try demo trip</button>':''}<button id="clear-journey-btn">Clear</button></div>
        <div id="journey-results-container">${resultHtml}</div>`;
    container.querySelectorAll<HTMLButtonElement>('[data-pick-station]').forEach(b=>b.onclick=()=>finder.open(b.dataset.pickStation as 'origin'|'destination'));
    const recheck=container.querySelector<HTMLButtonElement>('[data-trip-replan]');
    if(recheck)recheck.onclick=event=>{
        const owned=event.isTrusted&&event.detail===0&&event.currentTarget===recheck&&document.activeElement===recheck&&
            panelOpen&&leftPanelMode==='journey-planner'&&container.querySelector('[data-trip-replan]')===recheck&&
            visibleLayerControl(recheck)&&getComputedStyle(recheck).visibility==='visible';
        resumeTripView(owned?recheck:undefined);
    };
    document.getElementById('set-origin-btn').onclick=()=>setMode('set-origin');
    document.getElementById('set-dest-btn').onclick=()=>setMode('set-destination');
    const clear=container.querySelector<HTMLButtonElement>('#clear-journey-btn')!;
    clear.onclick=event=>{
        const explicit=event.isTrusted&&event.currentTarget===clear&&clear.isConnected&&panelOpen&&leftPanelMode==='journey-planner';
        const owned=explicit&&event.detail===0&&document.activeElement===clear;
        // An explicit Clear also cancels a pending map pick; internal callers can still set up their next pin.
        if(explicit&&(mode==='set-origin'||mode==='set-destination'))setMode('none');
        clearJourney();
        if(!owned||clear.isConnected||!panelOpen||leftPanelMode!=='journey-planner')return;
        const active=document.activeElement;
        if(active&&active!==document.body&&active.isConnected)return;
        const replacement=container.querySelector<HTMLButtonElement>('#clear-journey-btn');
        if(replacement&&visibleLayerControl(replacement)&&getComputedStyle(replacement).visibility==='visible')
            replacement.focus({preventScroll:true});
    };
    const compare=container.querySelector<HTMLButtonElement>('[data-compare-driving]');
    if(compare){
        if(groundPair!==undefined)compare.dataset.journeyRoadPair=groundPair;
        compare.onclick=requestDrive;
    }
    const walking=container.querySelector<HTMLButtonElement>('[data-compare-walk]');
    if(walking)walking.onclick=requestFullWalk;
    const walkToggle=container.querySelector<HTMLButtonElement>('[data-toggle-fullwalk]');
    if(walkToggle)walkToggle.onclick=()=>{fullWalkVisible=!fullWalkVisible;mapFullWalk();renderJourneyPlannerPanel();
        container.querySelector<HTMLButtonElement>('[data-toggle-fullwalk]')?.focus({preventScroll:true});};

    const toggle=container.querySelector<HTMLButtonElement>('[data-toggle-driving]');
    if(toggle)toggle.onclick=()=>{driveVisible=!driveVisible;mapDrivingRoute();renderJourneyPlannerPanel();
        container.querySelector<HTMLButtonElement>('[data-toggle-driving]')?.focus({preventScroll:true});};
    const alternativeFit=!journeyResult?.route&&hasVisibleJourneyAlternative();
    if(journeyResult?.route||alternativeFit){
        const fit=document.createElement('button');fit.type='button';fit.className='sf-plan sf-fit';
        fit.textContent=alternativeFit?'Fit shown paths on map':'Show whole trip on map';fit.onclick=fitJourney;
        const fitState=document.createElement('p');fitState.className='mode-hint';fitState.dataset.journeyFitState='';fitState.setAttribute('role','status');
        const actions=document.createElement('div');actions.className='journey-map-controls';actions.append(fit);
        if(alternativeFit){
            fit.dataset.journeyFitAlternative='';
            document.getElementById('journey-results-container')?.append(actions,fitState);
        }else{
            const refresh=document.createElement('button');
            refresh.type='button';refresh.className='trip-refresh-button';refresh.textContent='Refresh times';
            refresh.onclick=()=>{
                const ownsFocus=panelOpen&&leftPanelMode==='journey-planner'&&document.activeElement===refresh&&
                    visibleLayerControl(refresh)&&getComputedStyle(refresh).visibility==='visible';
                planJourney();
                tripRefreshFocus=ownsFocus?{node:refresh}:null;
                renderJourneyPlannerPanel();
            };
            actions.append(refresh);
            const trip=container.querySelector('.journey-result')!;
            trip.querySelector('.journey-summary')?.after(actions,fitState);
            updateJourneyAge();
        }
        syncJourneyFitCapability();
    }
    const demo=document.getElementById('example-trip-btn');
    if(demo)demo.onclick=event=>{
        const ownsExample=!NYC_MODE&&!RUSH_MODE&&!ARL_MODE&&panelOpen&&leftPanelMode==='journey-planner'&&
            event?.isTrusted&&event.detail===0&&event.currentTarget===demo&&document.activeElement===demo&&
            visibleLayerControl(demo)&&getComputedStyle(demo).visibility==='visible';
        journeyOrigin={type:'Point',coordinates:demoCoordinates[0]};
        journeyDestination={type:'Point',coordinates:demoCoordinates[2]};
        const request=journeyRequest;
        planJourney();
        if(ownsExample&&tripChecking&&journeyRequest===request+1&&document.activeElement===demo)
            tripRefreshFocus={node:demo,fromExample:true};
        renderJourneyPlannerPanel();
    };
    if(leftPanelMode==='journey-planner'){
        mapJourneyPoints();
        const active=document.activeElement;
        if(comparisonFocus&&(!active||active===document.body||!active.isConnected))journeyComparisonButton(comparisonFocus)?.focus({preventScroll:true});
        if(refreshFrom?.isConnected===false&&panelOpen){
            const after=document.activeElement;
            if(!after||after===document.body||after===refreshFrom){
                const next=tripChecking?container.querySelector<HTMLElement>('[data-trip-checking]'):
                    container.querySelector<HTMLButtonElement>('.journey-map-controls .trip-refresh-button')??recheck??
                    (focusOwner?.fromExample&&journeyResult?.reason?demo:null);
                if(next&&visibleLayerControl(next)&&getComputedStyle(next).visibility==='visible'){
                    next.focus({preventScroll:true});
                    if(tripChecking&&document.activeElement===next)tripRefreshFocus={node:next,fromExample:focusOwner?.fromExample};
                }
            }
        }
    }
}

function cityHasUnfinishedTrack(){
    return !!blueprintMemory.summary||
        (mode==='draw-track'&&(drawingLinePoints.length>0||draftUndo.length>0||draftRedo.length>0));
}

function renderUI() {
    document.title='Metro Atlas · '+CITY.name;
    document.documentElement.dataset.city=ACTIVE_CITY;
    const masthead = document.createElement('header');
    masthead.className = 'subway-masthead';
    masthead.innerHTML='<div class="subway-title">Metro Atlas <small>'+CITY.name+'</small></div><div class="clock-slot"></div>';
    uiContainer.appendChild(masthead);
    finder=createStationFinder({host:masthead,
        stations:()=>stations.features.filter(s=>s.id!==undefined).map(s=>({id:s.id!,name:String(s.properties.name),
            anchor:[s.geometry.coordinates[0],s.geometry.coordinates[1]] as const})),
        canOpen:()=>!ordinaryResetComplete&&!!map?.getSource('stations')&&mode==='none'&&!document.querySelector('.modal-backdrop[style*="flex"]')&&
            !document.querySelector('dialog.ac-city-dialog[open]')&&!document.querySelector('dialog.sandbox-save-dialog[open]'),
        cancel:(purpose,dialog)=>{
            if(purpose==='inspect'||leftPanelMode!=='journey-planner'||!panelOpen)return;
            const active=document.activeElement;
            const available=(target:HTMLElement)=>visibleLayerControl(target)&&getComputedStyle(target).visibility==='visible';
            // A result can replace the opener while the modal is open. Keep any usable native return.
            if(active instanceof HTMLElement&&active!==document.body&&!dialog.contains(active)&&available(active))return;
            const replacement=journeyPlannerPanel.querySelector<HTMLButtonElement>('[data-pick-station="'+purpose+'"]');
            if(replacement&&available(replacement))replacement.focus({preventScroll:true});
        },
        select:(id,purpose)=>{
            const stop=stations.features.find(s=>s.id===id);
            if(!stop||!map?.getSource('stations')||mode!=='none')return;
            if(purpose==='inspect'){
                if(!stationsToggle.checked){stationsToggle.checked=true;handleLayerToggle();}
                const alreadySelected=selectedStationId===id;
                selectStationForInspection(id);
                setLeftPanelMode('station-details');renderStationDetails();
                stationDetailsPanel.scrollTop=0;
                stationDetailsPanel.querySelector<HTMLElement>('[data-station-heading]')?.focus({preventScroll:true});
                const [lng,lat]=stop.geometry.coordinates,inspectMap=map;
                const requestedView=captureMapView(inspectMap);
                requestAnimationFrame(()=>{
                    if(map!==inspectMap||!map?.getSource('stations')||mode!=='none'||!stationsToggle.checked||
                        selectedStationId!==id||!panelOpen||leftPanelMode!=='station-details'||!stations.features.includes(stop)||
                        stop.geometry.coordinates[0]!==lng||stop.geometry.coordinates[1]!==lat)return;
                    const currentView=requestedView?captureMapView(inspectMap):null;
                    // A confirmed newer camera pose takes priority over this deferred fit.
                    if(requestedView&&currentView&&!sameHandoffCamera(requestedView,currentView))return;
                    map.resize?.();
                    if(alreadySelected){
                        // Search can recover a selected station that the player has panned away from.
                        try{
                            const frame=map.getCanvas?.()?.getBoundingClientRect?.(),p=map.project?.([lng,lat]);
                            if(!(frame?.width>0&&frame?.height>0)||
                                ![frame.left,frame.top,frame.right,frame.bottom,p?.x,p?.y,innerWidth,innerHeight].every(Number.isFinite))return;
                            const left=Math.max(0,frame.left),top=Math.max(0,frame.top);
                            const right=Math.min(innerWidth,frame.right),bottom=Math.min(innerHeight,frame.bottom);
                            if(right<=left||bottom<=top)return;
                            const x=frame.left+p.x,y=frame.top+p.y;
                            if(x>=left&&x<right&&y>=top&&y<bottom)return;
                        }catch{return;}
                    }
                    const compact=matchMedia('(max-width:1099px)').matches;
                    const padding=compact?{top:62,bottom:Math.min(230,Math.round(innerHeight*.31)),left:24,right:54}:{top:90,bottom:95,left:345,right:45};
                    map.fitBounds(new maplibregl.LngLatBounds([lng-.008,lat-.005],[lng+.008,lat+.005]),{
                        padding,duration:0,retainPadding:false,maxZoom:15});
                });
            }else{
                const point:Point={type:'Point',coordinates:[...stop.geometry.coordinates]};
                if(purpose==='origin')journeyOrigin=point;else journeyDestination=point;
                planJourney();renderJourneyPlannerPanel();
                journeyPlannerPanel.querySelector<HTMLButtonElement>('[data-pick-station="'+(purpose==='origin'?'destination':'origin')+'"]')?.focus({preventScroll:true});
            }
        }});

    // Left Panel Container
    leftPanelContainer = document.createElement('div');
    leftPanelContainer.className = 'panel left-panel';
    leftPanelContainer.id='map-inspector';
    const inspectorTabs=document.createElement('nav');
    inspectorTabs.className='inspector-tabs';
    inspectorTabs.setAttribute('aria-label','Operations');
    leftPanelContainer.append(inspectorTabs);
    const closePanel=document.createElement('button');
    closePanel.type='button';closePanel.className='map-dismiss';
    closePanel.textContent='×';closePanel.setAttribute('aria-label','Close inspector');
    // A map pointerup can open the panel under that same touch's synthetic click.
    // Dismiss only when the gesture started on Close (or from the keyboard).
    let closePressed=false;
    closePanel.onpointerdown=()=>{closePressed=true;};
    closePanel.onpointercancel=()=>{closePressed=false;};
    closePanel.onclick=event=>{
        if(event.detail===0||closePressed){
            const ownedService=event.isTrusted&&event.detail===0&&event.currentTarget===closePanel&&
                panelOpen&&leftPanelMode==='route-details'&&!stationService&&document.activeElement===closePanel&&
                matchMedia('(max-width:700px)').matches&&visibleLayerControl(closePanel)&&getComputedStyle(closePanel).visibility==='visible';
            const ownedJourney=event.isTrusted&&event.detail===0&&event.currentTarget===closePanel&&
                panelOpen&&leftPanelMode==='journey-planner'&&mode==='none'&&!RUSH_MODE&&!ARL_MODE&&
                document.activeElement===closePanel&&matchMedia('(max-width:700px)').matches&&
                visibleLayerControl(closePanel)&&getComputedStyle(closePanel).visibility==='visible'&&
                !document.querySelector('dialog[open],.modal-backdrop[style*="flex"]');
            const buildOwner=event.isTrusted&&event.detail===0&&event.currentTarget===closePanel&&
                panelOpen&&leftPanelMode==='construction'&&mode==='none'&&!RUSH_MODE&&!ARL_MODE&&!ordinaryResetComplete&&
                leftPanelContainer.contains(closePanel)&&document.activeElement===closePanel&&
                matchMedia('(max-width:700px)').matches&&visibleLayerControl(closePanel)&&
                getComputedStyle(closePanel).visibility==='visible'&&
                !document.querySelector('dialog[open],.modal-backdrop[style*="flex"]')?leftPanelContainer:null;
            const buildDock=buildOwner?uiContainer.querySelector<HTMLButtonElement>('#ac-build'):null;
            const journeyDock=ownedJourney?uiContainer.querySelector<HTMLButtonElement>('#ac-journey'):null;
            dismissInspector();
            const active=document.activeElement;
            if(journeyDock&&!panelOpen&&leftPanelMode==='journey-planner'&&mode==='none'&&
                (active===closePanel||active===document.body||active===null)&&
                uiContainer.querySelector('#ac-journey')===journeyDock&&visibleLayerControl(journeyDock)&&
                getComputedStyle(journeyDock).visibility==='visible'&&
                !document.querySelector('dialog[open],.modal-backdrop[style*="flex"]')){
                journeyDock.focus({preventScroll:true});
            }
            if(buildDock&&!ordinaryResetComplete&&buildOwner===leftPanelContainer&&buildOwner.hidden&&buildOwner.inert&&
                !panelOpen&&leftPanelMode==='construction'&&mode==='none'&&
                (active===closePanel||active===document.body||active===null)&&
                uiContainer.querySelector('#ac-build')===buildDock&&visibleLayerControl(buildDock)&&
                getComputedStyle(buildDock).visibility==='visible'&&
                !document.querySelector('dialog[open],.modal-backdrop[style*="flex"]')){
                buildDock.focus({preventScroll:true});
            }
            if(ownedService&&!panelOpen&&(active===closePanel||active===document.body||active===null)){
                const dock=uiContainer.querySelector<HTMLButtonElement>('#service-dock');
                if(dock&&visibleLayerControl(dock)&&getComputedStyle(dock).visibility==='visible')dock.focus({preventScroll:true});
            }
        }
        closePressed=false;
    };
    leftPanelContainer.appendChild(closePanel);
    uiContainer.appendChild(leftPanelContainer);
    
    // Construction Panel
    constructionPanel = document.createElement('div');
    constructionPanel.id = 'construction-panel';
    constructionPanel.className = 'panel-content';
    leftPanelContainer.appendChild(constructionPanel);
    
    constructionPanel.innerHTML = RUSH_MODE||ARL_MODE?'':`<h3>Construction</h3>`;
    if(RUSH_MODE||ARL_MODE||CAREER_MODE)renderRushEntry();
    if(!RUSH_MODE)constructionPanel.insertAdjacentHTML('beforeend','<div class="ledger-inline">Available budget <strong data-ledger-budget>'+formatBudget(simulationProgress.budget)+'</strong></div>');
    missionMarkup = document.createElement('div');
    missionMarkup.className = 'mission-card';
    missionMarkup.innerHTML = '<div class="mission-row"><div><div class="mission-kicker">FIRST SERVICE</div><div class="mission-title" aria-live="polite"></div></div><button type="button" class="practice-button" aria-pressed="false" disabled>Show practice stops</button></div><progress value="0" max="100" aria-label="First service progress"></progress><p class="mission-detail"></p><button class="first-step-action" data-first-step type="button" disabled></button>';
    practiceButton = missionMarkup.querySelector('.practice-button');
    practiceButton.addEventListener('click', togglePracticeSites);
    if(!RUSH_MODE&&!ARL_MODE)constructionPanel.appendChild(missionMarkup);
    if(!RUSH_MODE&&!ARL_MODE&&!CAREER_MODE)renderRushEntry();
    const runDemoFromBuild=(event:MouseEvent,button:HTMLButtonElement,express=false)=>{
        const owns=!NYC_MODE&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE&&panelOpen&&leftPanelMode==='construction'&&
            matchMedia('(max-width:700px)').matches&&event?.isTrusted&&event.detail===0&&event.currentTarget===button&&
            document.activeElement===button&&visibleLayerControl(button)&&getComputedStyle(button).visibility==='visible';
        const scene=owns?map:null,source=scene?.getSource('lines'),revision=simulationRevision,pause=pauseBtn;
        startDemo(express);
        if(!scene||!source||map!==scene||scene.getSource('lines')!==source||simulationRevision!==revision+1||
            !isPlaying||panelOpen||leftPanelMode!=='construction'||mode!=='none'||!leftPanelContainer.inert||!leftPanelContainer.hidden||
            visibleLayerControl(button)||pauseBtn!==pause)return;
        const active=document.activeElement;
        if((active===button||active===document.body||active===null)&&visibleLayerControl(pause)&&getComputedStyle(pause).visibility==='visible')
            pause.focus({preventScroll:true});
    };
    demoButton = document.createElement('button');
    demoButton.className = 'demo-button';
    demoButton.type = 'button';
    demoButton.textContent = 'Play demo route';
    demoButton.disabled = true;
    demoButton.onclick = event=>runDemoFromBuild(event,demoButton);
    if(NYC_MODE){demoButton.textContent='Build and run the L corridor';demoButton.title=formatCurrency(NYC_CORRIDOR_COST)+' modeled construction cost';}
    expressDemoButton=document.createElement('button');
    expressDemoButton.type='button';expressDemoButton.className='demo-button express-demo';
    expressDemoButton.textContent='Try express demo';expressDemoButton.disabled=true;
    expressDemoButton.onclick=event=>runDemoFromBuild(event,expressDemoButton,true);
    const demoActions=document.createElement('div');
    demoActions.className='demo-actions';demoActions.append(demoButton);if(!NYC_MODE)demoActions.append(expressDemoButton);
    if(!RUSH_MODE&&!NYC_MODE){
        if(!CAREER_MODE&&!ARL_MODE){
            const quote=document.createElement('p');
            quote.id='bangkok-demo-cost';quote.className='local-draft-note';
            quote.textContent='Either demo costs '+formatLedger(bangkokDemoBuildCost())+' in-game to build.';
            demoButton.setAttribute('aria-describedby',quote.id);
            expressDemoButton.setAttribute('aria-describedby',quote.id);
            constructionPanel.appendChild(quote);
        }
        constructionPanel.appendChild(demoActions);
    }
    blueCorridorCard=document.createElement('div');
    blueCorridorCard.className='blue-corridor-card';
    blueCorridorCard.innerHTML=`<button type="button" class="demo-button" aria-describedby="blue-corridor-note" disabled>Play MRT Blue Line corridor</button>
      <p class="local-draft-note" id="blue-corridor-note">Hua Lamphong to Tha Phra · Six mapped stops · ${formatCurrency(BLUE_CORRIDOR_COST)} in-game build cost. Train service is simulated. <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></p><p class="local-draft-note blue-corridor-error" role="alert"></p>`;
    blueCorridorButton=blueCorridorCard.querySelector('button')!;
    blueCorridorError=blueCorridorCard.querySelector('[role=alert]')!;
    blueCorridorButton.onclick=startBlueCorridor;
    if(!NYC_MODE&&!RUSH_MODE&&!ARL_MODE)constructionPanel.appendChild(blueCorridorCard);
    if(!RUSH_MODE&&!ARL_MODE)renderCityLaunch();
    modeHint = document.createElement('p');
    modeHint.className = 'mode-hint';
    modeHint.id='build-track-status';
    modeHint.setAttribute('role','status');
    if(RUSH_MODE||ARL_MODE)constructionPanel.appendChild(modeHint);
    const constructionTools = document.createElement('div');
    constructionTools.className = 'tool-grid';
    if(RUSH_MODE&&rushCard)rushCard.after(constructionTools);else constructionPanel.prepend(constructionTools);

    buildTrackBtn = document.createElement('button');
    buildTrackBtn.textContent = 'Build tracks';
    buildTrackBtn.title = 'Build tracks (B)';
    constructionTools.setAttribute('aria-label','Construction type');
    buildTrackBtn.setAttribute('aria-keyshortcuts','B');
    buildTrackBtn.onclick = event => setBuildToolFromInspector(buildTrackBtn,'draw-track',event);
    constructionTools.appendChild(buildTrackBtn);

    buildStationBtn = document.createElement('button');
    buildStationBtn.textContent = 'Place station';
    buildStationBtn.title = 'Place station (S)';
    buildStationBtn.setAttribute('aria-keyshortcuts','S');
    buildStationBtn.onclick = event => setBuildToolFromInspector(buildStationBtn,'place-station',event);
    constructionTools.appendChild(buildStationBtn);
    
    deleteBtn = document.createElement('button');
    deleteBtn.textContent = 'Remove';
    deleteBtn.onclick = event=>{
        const enter=mode!=='delete';
        const owned=enter&&panelOpen&&leftPanelMode==='construction'&&ownsCompactRemoveFocus(event,deleteBtn);
        setMode(enter?'delete':'none');
        if(owned&&mode==='delete'&&!panelOpen)focusAfterRemoveControl(deleteBtn,mapActions?.querySelector<HTMLElement>('[data-map-cancel]'));
    };
    constructionTools.appendChild(deleteBtn);

    const constructionOptions = document.createElement('div');
    constructionOptions.id = 'construction-options';
    constructionOptions.tabIndex=-1;
    constructionOptions.setAttribute('role','region');
    constructionOptions.setAttribute('aria-label','Track options');
    constructionOptions.style.display = 'none';
    constructionTools.after(constructionOptions);
    blueprintCard=document.createElement('aside');blueprintCard.className='blueprint-memory';blueprintCard.hidden=true;
    blueprintCard.setAttribute('aria-label','Paused track draft');
    blueprintCard.innerHTML='<p></p><div class="blueprint-choice"><button type="button" data-blueprint-resume>Resume track</button><button type="button" data-blueprint-discard>Discard draft</button></div>';
    constructionTools.after(blueprintCard);
    if(!RUSH_MODE&&!ARL_MODE)constructionTools.after(modeHint);
    blueprintCard.querySelector<HTMLButtonElement>('[data-blueprint-resume]')!.onclick=event=>{
        const keyboard=event?.isTrusted&&event.detail===0&&!RUSH_MODE&&!ARL_MODE&&!matchMedia('(min-width:901px)').matches;
        const source=blueprintCard.querySelector<HTMLButtonElement>('[data-blueprint-resume]');
        const owner=keyboard&&source&&event.currentTarget===source&&document.activeElement===source&&
            panelOpen&&leftPanelMode==='construction'&&blueprintMemory.summary&&
            uiContainer.dataset.mapReady==='true'&&visibleLayerControl(source)&&getComputedStyle(source).visibility==='visible'&&
            canTransferCanvasFocus()?map:null;
        const rail=owner?.getSource('lines'),options=rail&&mapActions?.querySelector<HTMLButtonElement>('[data-map-options]');
        setMode('draw-track','resume');
        if(keyboard){
            // A repeated activation must not land on Track (which clears the newly resumed work).
            const active=document.activeElement;
            if(options&&source?.isConnected&&blueprintCard.querySelector('[data-blueprint-resume]')===source&&
                map===owner&&owner.getSource('lines')===rail&&uiContainer.dataset.mapReady==='true'&&
                mode==='draw-track'&&!blueprintMemory.summary&&!panelOpen&&leftPanelMode==='construction'&&
                uiContainer.dataset.panel==='map'&&leftPanelContainer.hidden&&leftPanelContainer.inert&&
                (active===source||active===document.body||active===null)&&
                mapActions?.querySelector('[data-map-options]')===options&&canTransferCanvasFocus()&&
                visibleLayerControl(options)&&getComputedStyle(options).visibility==='visible')options.focus({preventScroll:true});
            return;
        }
        if(panelOpen)constructionOptions.querySelector<HTMLElement>('button:not(:disabled)')?.focus({preventScroll:true});
        else uiContainer.querySelector<HTMLElement>('button[data-dock-tool="draw-track"]')?.focus({preventScroll:true});
    };
    blueprintCard.querySelector<HTMLButtonElement>('[data-blueprint-discard]')!.onclick=()=>{
        blueprintMemory.discard();updateDrawingUIState();buildTrackBtn.focus();
        modeHint.textContent='Unbuilt track discarded. Your saved and operating lines are unchanged.';
    };
    
    drawingControls = document.createElement('div');
    drawingControls.className = 'drawing-controls';
    
    const finishBtn = document.createElement('button');
    finishBtn.textContent = 'Finish';
    finishBtn.title = 'Finish the track (Enter)';
    finishLineBtn = finishBtn;
    finishBtn.onclick = handleFinishLineClick;
    if(CAREER_MODE)bindCareerTrackFinishKeys(finishBtn);

    undoPointBtn = document.createElement('button');
    undoPointBtn.textContent = 'Undo';
    undoPointBtn.onclick = handleUndoPointClick;
    
    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Clear blueprint';
    cancelBtn.onclick = handleCancelDrawClick;
    
    drawingControls.appendChild(undoPointBtn);
    drawingControls.appendChild(cancelBtn);
    drawingControls.appendChild(finishBtn);
    constructionOptions.appendChild(drawingControls);
    const handleControls=document.createElement('div');handleControls.className='ai-blueprint-edit';
    handleControls.innerHTML='<label for="draft-handle-picker">Next map click</label><select id="draft-handle-picker" data-draft-handle><option value="-1">Add point</option></select><button type="button" data-draft-redo disabled>Redo edit</button><button type="button" data-draft-remove-handle hidden>Remove selected handle</button>';
    const handlePicker=handleControls.querySelector<HTMLSelectElement>('select')!;
    handlePicker.onchange=()=>{
        const next=Number(handlePicker.value);
        if(mode==='draw-track'&&next!==moveDraftHandle&&Number.isInteger(next)&&next>=-1&&next<drawingLinePoints.length)
            map?.invalidateCapturedTap?.();
        moveDraftHandle=next;
        // The last-point guide previews appending, not relocating an existing point.
        if(moveDraftHandle>=0)updateDataSource('drawing-guide',{type:'FeatureCollection',features:[]});
        updateDraftOptionsToggle();
        updateCostDisplay();
    };
    handleControls.querySelector<HTMLButtonElement>('[data-draft-redo]')!.onclick=handleRedoPointClick;
    const removeDraftHandle=handleControls.querySelector<HTMLButtonElement>('[data-draft-remove-handle]')!;
    removeDraftHandle.onclick=event=>{
        const index=moveDraftHandle;
        if(event.currentTarget!==removeDraftHandle||!removeDraftHandle.isConnected||removeDraftHandle.hidden||
            !draftOptionsOpen()||!map?.getSource('drawing-line')||Number(handlePicker.value)!==index||
            !Number.isInteger(index)||index<=0||index>=drawingLinePoints.length-1)return;
        const owned=event.isTrusted&&document.activeElement===removeDraftHandle;
        const next=editTrackDraft(drawingLinePoints,{kind:'remove',index});
        map.invalidateCapturedTap?.();
        draftUndo.push(drawingLinePoints);if(draftUndo.length>32)draftUndo.shift();
        draftRedo=[];drawingLinePoints=next;refreshDraftEditor();
        const active=document.activeElement;
        if(owned&&draftOptionsOpen()&&(active===removeDraftHandle||active===document.body||active===null)&&
            visibleLayerControl(handlePicker)&&getComputedStyle(handlePicker).visibility==='visible')
            handlePicker.focus({preventScroll:true});
    };
    constructionOptions.append(handleControls);

    const costContainer = document.createElement('div');
    costContainer.className = 'info-display';
    costDisplay = document.createElement('span');
    costContainer.classList.add('construction-quote');
    costContainer.appendChild(costDisplay);
    costContainer.insertAdjacentHTML('beforeend','<small data-site-breakdown></small><small data-site-survey></small><small data-alignment-review></small><small id="build-track-only-warning" hidden></small><button type="button" data-build-track-only aria-describedby="build-track-only-warning" hidden disabled>Build track only</button>');
    bindTrackOnlyCheckout(costContainer.querySelector<TrackOnlyButton>('[data-build-track-only]')!);
    constructionOptions.appendChild(costContainer);
    
    constructionOptions.insertAdjacentHTML('beforeend', `
        <label>Number of Tracks</label>
        <div id="track-count-control" class="segmented-control"></div>
        <p class="mode-hint" id="track-count-note">Track count changes the construction quote and map appearance, not operating capacity.</p>
        <label for="elevation-slider">Elevation</label>
        <div class="ai-elevation"><button type="button" data-elevation-step="-1" aria-label="Lower track by one metre">−</button><span id="elevation-value">0m</span><button type="button" data-elevation-step="1" aria-label="Raise track by one metre">+</button></div>
        <input aria-label="Track elevation in metres" type="range" id="elevation-slider" min="-40" max="0" value="0">
        <label>Method</label>
        <div id="build-method-control" class="segmented-control"></div>
    `);
    
    updateCostDisplay();

    const trackCountContainer = document.getElementById('track-count-control');
    ['single', 'parallel', 'quad'].forEach(val => {
        const input = document.createElement('input');
        input.type = 'radio'; input.id = `track-${val}`; input.name = 'trackCount'; input.value = val;
        input.setAttribute('aria-describedby','track-count-note');
        if (val === trackCount) input.checked = true;
        input.onchange = () => { trackCount = val as TrackCount; updateCostDisplay(); };
        const label = document.createElement('label');
        label.htmlFor = `track-${val}`; label.textContent = val.charAt(0).toUpperCase() + val.slice(1);
        trackCountContainer.appendChild(input);
        trackCountContainer.appendChild(label);
    });

    (document.getElementById('elevation-slider') as HTMLInputElement).oninput = (e) => {
        elevation = parseInt((e.target as HTMLInputElement).value);
        document.getElementById('elevation-value').textContent = `${elevation}m`;
        updateCostDisplay();
    };

    constructionOptions.querySelectorAll<HTMLButtonElement>('[data-elevation-step]').forEach(btn=>btn.onclick=()=>{
        const slider=document.querySelector<HTMLInputElement>('#elevation-slider')!;
        const v=Math.max(Number(slider.min),Math.min(Number(slider.max),Number(slider.value)+Number(btn.dataset.elevationStep)));
        slider.value=String(v);slider.dispatchEvent(new Event('input'));
    });
    const buildMethodContainer = document.getElementById('build-method-control');
    ['cut-and-cover', 'tbm', 'viaduct'].forEach(val => {
        const input = document.createElement('input');
        input.type = 'radio'; input.id = `method-${val}`; input.name = 'buildMethod'; input.value = val;
        if (val === buildMethod) input.checked = true;
        input.onchange = () => {
            buildMethod = val as BuildMethod;
            const slider = document.querySelector<HTMLInputElement>('#elevation-slider')!;
            slider.min = val === 'viaduct' ? '0' : '-40';
            slider.max = val === 'viaduct' ? '40' : '0';
            elevation = val === 'viaduct' ? 12 : val === 'tbm' ? -12 : 0;
            if(val==='tbm')slider.max='-1';
            slider.value = String(elevation);
            document.getElementById('elevation-value').textContent = `${elevation}m`;
            updateCostDisplay();
        };
        const label = document.createElement('label');
        label.htmlFor = `method-${val}`; label.textContent = val === 'cut-and-cover' ? 'Cut & Cover' : val === 'viaduct' ? 'Viaduct' : 'Bored tunnel';
        buildMethodContainer.appendChild(input);
        buildMethodContainer.appendChild(label);
    });

    // Scenario Management section
    const scenarioManagement = document.createElement('div');
    scenarioManagement.className = 'scenario-management';
    scenarioManagement.innerHTML = `
      <h4>Scenario</h4>
      <div class="tool-grid">
        <button type="button" id="save-now-btn" aria-keyshortcuts="Control+S Meta+S" disabled>Save now</button>
        <button id="import-btn"${ARL_MODE?' disabled aria-describedby="historical-import-reason"':''}>Import layout</button>
        <button id="export-btn">Export layout</button>
      </div>
      ${ARL_MODE?'<p id="historical-import-reason" class="local-draft-note">Historical replay uses a fixed route; layouts cannot be imported here.</p>':''}
      <p id="layout-export-notice" class="local-draft-note" role="status"></p>
    `;
    draftStatus = document.createElement('p');
    draftStatus.className = 'local-draft-note';
    draftStatus.setAttribute('role', 'status');
    draftStatus.textContent = ARL_MODE?'Save your historical replay setup to keep fleet and departure settings. Reload restarts at 07:00.':'Your layout, balance, and clock save on this device. Trains start fresh after reload.';
    scenarioManagement.appendChild(draftStatus);
    constructionPanel.appendChild(scenarioManagement);
    document.getElementById('save-now-btn').onclick=runManualSave;
    document.getElementById('import-btn').onclick = handleImportScenario;
    if(NYC_MODE){const imp=document.querySelector<HTMLButtonElement>('#import-btn')!;imp.disabled=true;imp.title='Cross-city imports are not supported yet.';}
    document.getElementById('export-btn').onclick = ()=>handleExportScenario();
    window.addEventListener('storage', event => {
        if((event.key===DRAFT_KEY||event.key===null)&&draftWriteGuard?.revisionStatus()==='conflict'){
            draftStatus.textContent=manualSaveMessage('updated-elsewhere',0);
            showStarterSaveReceipt('updated-elsewhere',false);
        }
    });

    // Other Left Panels
    journeyPlannerPanel = document.createElement('div');
    journeyPlannerPanel.id = 'journey-planner-panel';
    journeyPlannerPanel.className = 'panel-content';
    routeDetailsPanel = document.createElement('div');
    routeDetailsPanel.id = 'route-details-panel';
    routeDetailsPanel.className = 'panel-content';
    demandDetailsPanel = document.createElement('div');
    demandDetailsPanel.id = 'demand-details-panel';
    demandDetailsPanel.className = 'panel-content';
    leftPanelContainer.appendChild(journeyPlannerPanel);
    leftPanelContainer.appendChild(routeDetailsPanel);
    leftPanelContainer.appendChild(demandDetailsPanel);
    stationDetailsPanel=document.createElement('div');
    stationDetailsPanel.id='station-details-panel';stationDetailsPanel.className='panel-content';
    leftPanelContainer.appendChild(stationDetailsPanel);


    // Right Panel
    const rightPanel = document.createElement('div');
    rightPanel.className = 'panel right-panel';
    rightPanel.id='network-layers';rightPanel.inert=true;rightPanel.setAttribute('role','region');
    rightPanel.setAttribute('aria-labelledby','network-layers-title');
    const layersTrigger=document.createElement('button');
    layersTrigger.type='button';layersTrigger.id='layers-trigger';
    layersTrigger.setAttribute('aria-expanded','false');layersTrigger.setAttribute('aria-controls','network-layers');
    let layerOpener:HTMLButtonElement|undefined;
    const dismissLayer=(restore:boolean,from?:HTMLButtonElement)=>{
        if(!rightPanel.classList.contains('open'))return;
        rightPanel.classList.remove('open');rightPanel.inert=true;
        layersTrigger.setAttribute('aria-expanded','false');
        if(restore)pickLayerFocus(visibleLayerControl,from,layerOpener,layersTrigger,uiContainer.querySelector<HTMLButtonElement>('#ap-layers'))?.focus({preventScroll:true});
        layerOpener=undefined;
    };
    closeMapLayers=(restore=false)=>dismissLayer(restore);
    const toggleLayer=(opener:HTMLButtonElement)=>{
        if(rightPanel.classList.contains('open')){dismissLayer(true,opener);return;}
        layerOpener=opener;rightPanel.classList.add('open');rightPanel.inert=false;
        if(matchMedia('(max-width:700px)').matches)showPanel(false);
        layersTrigger.setAttribute('aria-expanded','true');
        const focusable=Array.from(rightPanel.querySelectorAll<HTMLElement>('button,input,select,a[href]'));
        pickLayerFocus(visibleLayerControl,closeLayers,...focusable)?.focus({preventScroll:true});
    };
    layersTrigger.onclick=()=>toggleLayer(layersTrigger);
    layersTrigger.addEventListener(TOGGLE_LAYERS,event=>{
        if(event instanceof CustomEvent&&event.detail instanceof HTMLButtonElement)toggleLayer(event.detail);
    });
    layersTrigger.addEventListener(DISMISS_LAYERS,()=>dismissLayer(false));
    document.addEventListener('keydown', event => {
        if(ordinaryResetComplete||event.defaultPrevented||event.key!=='Escape'||!rightPanel.classList.contains('open')||
           document.querySelector('dialog[open],.modal-backdrop[style*="flex"]'))return;
        event.preventDefault();event.stopPropagation();if(!event.repeat)dismissLayer(true);
    });
    const rightPanelHeader = document.createElement('div');
    rightPanelHeader.className = 'panel-header';
    rightPanelHeader.innerHTML = `<h3 id="network-layers-title">Map layers</h3>`;
    const headerButtons = document.createElement('div');
    headerButtons.className = 'header-buttons';

    const aboutBtn = document.createElement('button');
    aboutBtn.className = 'icon-btn';
    aboutBtn.textContent = 'About';
    aboutBtn.onclick = showAboutPanel;
    headerButtons.appendChild(aboutBtn);

    const settingsBtn = document.createElement('button');
    settingsBtn.className = 'icon-btn';
    settingsBtn.id='map-source-settings';
    settingsBtn.setAttribute('aria-haspopup','dialog');
    settingsBtn.textContent = 'Settings';
    settingsBtn.onclick = showApiConfigPanel;
    headerButtons.appendChild(settingsBtn);
    mapModeButton=document.createElement('button');mapModeButton.type='button';mapModeButton.id='map-mode';
    mapModeButton.textContent='City atlas';mapModeButton.onclick=event=>void switchMapRenderer(event);
    headerButtons.appendChild(mapModeButton);

    rightPanelHeader.appendChild(headerButtons);
    rightPanel.appendChild(rightPanelHeader);
    uiContainer.appendChild(rightPanel);
    const closeLayers=document.createElement('button');
    closeLayers.type='button';closeLayers.textContent='×';closeLayers.className='ai-layer-close';
    closeLayers.setAttribute('aria-label','Close map layers');closeLayers.onclick=()=>dismissLayer(true);
    rightPanelHeader.append(closeLayers);
    const cameraControls=document.createElement('div');cameraControls.className='ai-camera';
    cameraControls.setAttribute('aria-label','Map camera');
    const cameraButton=(label:string,action:()=>void)=>{
        const btn=document.createElement('button');btn.type='button';btn.textContent=label;
        btn.onclick=()=>{
            const renderer=map instanceof SchematicMap?map:null;
            const before=captureMapView(renderer);
            action();
            if(!renderer||map!==renderer||!before)return;
            const after=captureMapView(renderer);
            if(after&&!sameHandoffCamera(before,after))renderer.invalidateCameraButtonTap();
        };
        cameraControls.append(btn);return btn;
    };
    const north=cameraButton('⌖',()=>{if(map?.setBearing)map.setBearing(0);});north.setAttribute('aria-label','Reset north');
    const cameraMode=cameraButton('3D',()=>{
        if(!map?.setPitch)return;
        const tilted=(map.getPitch?.()??0)<1;map.setPitch(tilted?49:0);
        cameraMode.textContent=tilted?'2D':'3D';cameraMode.setAttribute('aria-pressed',String(tilted));
    });
    cameraMode.id='atlas-camera-mode';cameraMode.setAttribute('aria-label','Tilt city map');cameraMode.setAttribute('aria-pressed','false');
    const plus=cameraButton('+',()=>{if(map?.zoomIn)map.zoomIn();});plus.setAttribute('aria-label','Zoom in');
    const minus=cameraButton('−',()=>{if(map?.zoomOut)map.zoomOut();});minus.setAttribute('aria-label','Zoom out');
    trackLegend=document.createElement('aside');trackLegend.className='ai-track-legend';trackLegend.hidden=true;
    trackLegend.setAttribute('aria-label','Track legend');uiContainer.append(cameraControls,trackLegend);

    
    function createToggle(label: string, checked: boolean, handler: () => void): HTMLInputElement {
        const container = document.createElement('div');
        container.className = 'layer-toggle';
        const text=document.createElement('label');
        text.textContent=label;
        container.appendChild(text);
        const switchLabel = document.createElement('label');
        switchLabel.className = 'switch';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.id='layer-'+label.toLowerCase().replace(/[^a-z]+/g,'-');
        text.htmlFor=input.id;
        input.checked = checked;
        input.onchange = handler;
        switchLabel.appendChild(input);
        input.setAttribute('aria-label', label);
        const slider = document.createElement('span');
        slider.className = 'slider';
        switchLabel.appendChild(slider);
        container.appendChild(switchLabel);
        rightPanel.appendChild(container);
        return input;
    }
    const trackOverlayNote=document.createElement('small');
    trackOverlayNote.id='layer-track-overlay-note';
    trackOverlayNote.hidden=true;
    trackOverlayNote.textContent='Turn Tracks on to see the selected overlay.';
    const updateTrackOverlayNote=()=>{
        const hidden=tracksToggle.checked||depthToggle.checked===speedToggle.checked;
        if(trackOverlayNote.hidden!==hidden)trackOverlayNote.hidden=hidden;
        for(const control of [depthToggle,speedToggle]){
            const before=control.getAttribute('aria-describedby')??'';
            const ids=before.split(/\s+/).filter(Boolean),describe=!hidden&&control.checked;
            if(ids.includes(trackOverlayNote.id)===describe)continue;
            const description=(describe?[...ids,trackOverlayNote.id]:ids.filter(id=>id!==trackOverlayNote.id)).join(' ');
            if(description)control.setAttribute('aria-describedby',description);
            else control.removeAttribute('aria-describedby');
        }
    };
    tracksToggle = createToggle('Tracks', true, ()=>{updateTrackOverlayNote();handleLayerToggle();});
    stationsToggle = createToggle('Stations', true, ()=>{if(stationsToggle.checked)clearTrackAnchorCue();handleLayerToggle(false);if(mode==='place-station')refreshStopLayerHint();});
    trainsToggle = createToggle('Trains', true, ()=>{
        if(map instanceof SchematicMap&&trainsToggle.checked&&map.getLayer('trains-layer')?.layout?.visibility==='none')
            updateDataSource('trains',{...trains});
        handleLayerToggle(false);
    });
    depthToggle = createToggle('Track elevations', false, ()=>{if(depthToggle.checked)speedToggle.checked=false;updateTrackOverlayNote();handleLayerToggle();});
    speedToggle = createToggle('Track speeds',false,()=>{if(speedToggle.checked)depthToggle.checked=false;updateTrackOverlayNote();handleLayerToggle();});
    rightPanel.appendChild(trackOverlayNote);
    demandToggle = createToggle('Demand', false, ()=>handleLayerToggle(false));
    buildingsToggle=createToggle('Mapped buildings',NYC_MODE,()=>handleLayerToggle(false));
    attachNetworkPrint(rightPanel,()=>({city:ACTIVE_CITY,lines:lines.features,stations:stations.features,clock:simulationProgress.simTime,mode:ARL_MODE?'ARL historical replay':RUSH_MODE?'Rush hour':CAREER_MODE?'Career':'Sandbox'}));

    const dock=document.createElement('nav');dock.className='transit-dock';dock.setAttribute('aria-label','Map tools');
    const icon=(path:string)=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
    const dockItem=(button:HTMLButtonElement,label:string,path:string,click?:()=>void)=>{
        button.type='button';button.innerHTML=icon(path)+'<span>'+label+'</span>';
        if(click)button.onclick=click;dock.append(button);
    };
    const useTool=(target:Mode)=>{
        if(ARL_MODE||!map?.getSource('lines'))return;
        if(mode===target){setMode('none');return;}
        if(leftPanelMode!=='construction')setLeftPanelMode('construction');
        setMode(target);
    };
    const stopBtn=document.createElement('button');stopBtn.dataset.dockTool='place-station';
    dockItem(stopBtn,'Stop','<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M10 12h4m-2-2v4"/>',()=>useTool('place-station'));
    const trackBtn=document.createElement('button');trackBtn.dataset.dockTool='draw-track';
    dockItem(trackBtn,'Track','<path d="M7 3 5 21M17 3l2 18M5 6h14M5 12h14M4 18h16"/>',()=>useTool('draw-track'));
    if(ARL_MODE)for(const editTool of [stopBtn,trackBtn]){
        editTool.disabled=true;
        editTool.title='Historical replay uses a fixed route.';
    }
    const serviceBtn=document.createElement('button');serviceBtn.id='service-dock';
    dockItem(serviceBtn,'Service','<path d="M4 8h16m-5-4 5 4-5 4M20 16H4m5-4-5 4 5 4"/>');
    serviceBtn.onclick=event=>{
        if(leftPanelMode!=='route-details'){setLeftPanelMode('route-details');return;}
        const open=!panelOpen;showPanel(open);
        if(open&&event.detail===0)focusStationServiceReturn();
    };
    dockItem(layersTrigger,'Layers','<path d="m12 4 8 5-8 5-8-5 8-5Zm8 9-8 5-8-5m16 4-8 5-8-5"/>');
    uiContainer.appendChild(dock);

    constructionBtn=document.createElement('button');constructionBtn.textContent='Build & saves';
    constructionBtn.onclick=()=>{if(leftPanelMode==='construction')showPanel(true);else setLeftPanelMode('construction');};
    plannerBtn=document.createElement('button');plannerBtn.textContent='Journey plan';
    plannerBtn.onclick=()=>setLeftPanelMode('journey-planner');
    analyticsBtn=document.createElement('button');analyticsBtn.textContent='Network';
    analyticsBtn.onclick=()=>setLeftPanelMode('route-details');
    for(const btn of [constructionBtn,plannerBtn,analyticsBtn]){
        btn.setAttribute('aria-controls','map-inspector');inspectorTabs.append(btn);
    }

    // HUD
    const hud = document.createElement('div');
    hud.className = 'hud';
    hud.innerHTML = `
        <span id="budget-display"><small>Budget</small><span class="value">$5.00B</span></span>
        <span id="cashflow-display"${CAREER_MODE?' title="Operating net at the last hourly close: fares collected minus operating charges posted. Shows $0 until the first close; the first sample after loading may be shorter than an hour. Construction is separate."':RUSH_MODE||ARL_MODE?'':' title="Operating net at the last hourly close: fares plus service contract payments, minus operating costs. Shows $0 until the first close; the first sample after loading may be shorter than an hour. Construction and grants are separate."'}><small>${!CAREER_MODE&&(RUSH_MODE||ARL_MODE)?'Last hour':'Net at close'}</small><span class="value">${formatCashflow(0,!CAREER_MODE&&(RUSH_MODE||ARL_MODE))}</span></span>
        <span id="ridership-display"><small>Arrivals</small><span class="value">0</span></span>
        <span id="wait-time-display" title="Average time for completed rail trips, from simulated trip start to arrival at the final station. Includes any walk to the first station, but not the final walk."><small>Trip time</small><span class="value">0s</span></span>
        <span><small>Trains</small><span class="value" id="trains-count">0</span></span>
        <span id="time-display" title="Game time: one real second is two game minutes">00:00</span>
        <div class="play-controls">
            <button id="play-btn" type="button" aria-label="Run">${icon('<path d="M9 5v14l11-7z" fill="currentColor"/>')}</button>
            <button id="pause-btn" type="button" aria-label="Pause" style="display:none">${icon('<path d="M9 5v14m6-14v14" stroke-width="3"/>')}</button>
        </div>
    `;
    masthead.querySelector('.clock-slot')!.appendChild(hud);
    playBtn = document.getElementById('play-btn') as HTMLButtonElement;
    pauseBtn = document.getElementById('pause-btn') as HTMLButtonElement;
    trainsCountDisplay = document.getElementById('trains-count') as HTMLSpanElement;
    timeDisplay = document.getElementById('time-display') as HTMLSpanElement;
    ridershipDisplay = hud.querySelector('#ridership-display .value') as HTMLSpanElement;
    budgetDisplay = hud.querySelector('#budget-display .value') as HTMLSpanElement;
    cashflowDisplay = hud.querySelector('#cashflow-display .value') as HTMLSpanElement;
    waitTimeDisplay = hud.querySelector('#wait-time-display .value') as HTMLSpanElement;

    playBtn.title = 'Run the simulation (R)';
    pauseBtn.title = 'Pause the simulation (R)';
    playBtn.onclick = event => setPlayingFromHud(true,event);
    playBtn.onblur = () => {arlHudPauseHandoff=false;};
    pauseBtn.onclick = event => setPlayingFromHud(false,event);
    addPlaybackControls(hud);
    playBtn.onkeydown = pauseBtn.onkeydown = handleHudPlaybackKey;

    createApiConfigPanel();
    createAboutPanel();
    updateApiBanner();
    renderMapActions();
    dispatchGuide=installAtlasConsole({parent:uiContainer,challenge:RUSH_MODE||ARL_MODE||CAREER_MODE,modeName:ARL_MODE?'Historical replay':RUSH_MODE?'Rush hour':CAREER_MODE?'Career':'Sandbox',openBuild:()=>setLeftPanelMode('construction'),openTrip:openJourneyFromDock,hasUnfinishedTrack:cityHasUnfinishedTrack,
        attachCareerTrackSaveNote:CAREER_MODE?render=>{renderCityCareerTrackNote=render;updateCareerTrackSwitchNote();return updateCareerTrackSwitchNote;}:undefined,buildStarter:()=>NYC_MODE?startNewYork():startBlueCorridor(),starterLoading:()=>nycDemandState==='unavailable'?'Commute data unavailable. You can still build your own network.':'Loading New York commute data…',firstAction:dispatchAction,starterCost:formatCurrency(NYC_MODE?NYC_CORRIDOR_COST:BLUE_CORRIDOR_COST),preview:setStarterPreview,primary:NYC_MODE?demoButton:blueCorridorButton});
    setLeftPanelMode('construction');
    showPanel(RUSH_MODE);
    renderJourneyPlannerPanel(); // Initial render
    renderFirstService();
    document.addEventListener('keydown', event => {
        if(ordinaryResetComplete||event.defaultPrevented)return;
        const target = event.target instanceof Element?event.target:null;
        const modalOpen=!!document.querySelector('dialog[open],.modal-backdrop[style*="flex"]');
        if(manualSaveKey(event,!!map?.getSource('lines')&&!suppressSave,
            !!target?.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"])'),
            modalOpen)){event.preventDefault();runManualSave();return;}
        // Leave modal shortcuts, including native Escape, to the open dialog.
        if (modalOpen||!map?.getSource('lines')||event.repeat||event.metaKey||event.ctrlKey||event.altKey)return;
        const editing=!!target?.closest('input,select,textarea,[contenteditable]');
        if(event.key==='Escape'&&draftOptionsOpen()&&(!editing||leftPanelContainer.contains(target))){
            event.preventDefault();dismissInspector();return;
        }
        if(editing)return;
        if (event.key === 'Escape' && mode !== 'none') {
            event.preventDefault();
            const restore=mode==='draw-track'&&mapActions.contains(target);
            let returnToJourney=false;
            if(event.isTrusted&&!RUSH_MODE&&!ARL_MODE&&!panelOpen&&leftPanelMode==='journey-planner'&&
                (mode==='set-origin'||mode==='set-destination')&&target===document.activeElement){
                const canvas=map.getCanvas(),done=mapActions?.querySelector<HTMLButtonElement>('[data-map-cancel]');
                const owner=target===canvas?canvas:target===done?done:null;
                returnToJourney=target===document.body||!!owner&&visibleLayerControl(owner)&&getComputedStyle(owner).visibility==='visible';
            }
            setMode('none');
            if(returnToJourney)showPanel(true,true); // Same retained Journey as the map's Done action.
            else if(restore&&(mode as Mode)==='none')map.getCanvas()?.focus({preventScroll:true});
            return;
        }
        if(event.key==='Escape'&&panelOpen){dismissInspector();return;}
        if (target?.closest('button,a')) return;
        // Enter on a native disclosure toggles its details, not the Track checkout.
        if (event.key === 'Enter' && mode === 'draw-track' && drawingLinePoints.length >= 2 && !target?.closest('summary')) {
            event.preventDefault(); handleFinishLineClick(); return;
        }
        if (!ARL_MODE && event.key.toLowerCase() === 's') { setLeftPanelMode('construction'); setMode('place-station'); }
        if (!ARL_MODE && event.key.toLowerCase() === 'b') { setLeftPanelMode('construction'); setMode('draw-track'); }
        if (event.key.toLowerCase() === 'r') setPlaying(!isPlaying);
    });
}

function setupMapLayers() {
    if (!map) return;
    
    const emptyFc: FeatureCollection<any> = { type: 'FeatureCollection', features: [] };
    
    // --- SOURCES ---
    if(!(RUSH_MODE||ARL_MODE||CAREER_MODE)){
        const proposal=NYC_MODE?nycCorridorLayout():blueCorridorLayout();
        map.addSource('starter-preview',{type:'geojson',data:{type:'FeatureCollection',features:[...proposal.lines,...proposal.stations]}});
        map.addLayer({id:'starter-preview-rail',type:'line',source:'starter-preview',filter:['==',['geometry-type'],'LineString'],layout:{visibility:'none'},paint:{'line-color':'#9ad1ac','line-width':3,'line-dasharray':[2,2]}});
        map.addLayer({id:'starter-preview-stops',type:'circle',source:'starter-preview',filter:['==',['geometry-type'],'Point'],layout:{visibility:'none'},paint:{'circle-color':'#172d29','circle-radius':4,'circle-stroke-width':2,'circle-stroke-color':'#aad7b4'}});
    }
    map.addSource('mapped-buildings',{type:'geojson',data:emptyFc});
    map.addLayer(NYC_MODE&&!(map instanceof SchematicMap)?{id:'mapped-buildings',type:'fill-extrusion',source:'mapped-buildings',layout:{visibility:'none'},
        paint:{'fill-extrusion-color':'#748089','fill-extrusion-height':['coalesce',['get','heightM'],0],'fill-extrusion-opacity':.76}}:
        {id:'mapped-buildings',type:'fill',source:'mapped-buildings',layout:{visibility:'none'},paint:{'fill-color':'#ad9783','fill-opacity':.57}});
    if(mappedBuildings)updateDataSource('mapped-buildings',mappedBuildings);
    map.addSource('lines', { type: 'geojson', data: lines });
    map.addSource('lines-speed',{type:'geojson',data:emptyFc});
    map.addSource('stations', { type: 'geojson', data: stations });
    if(NYC_MODE){
        map.addSource('nyc-interchange',{type:'geojson',data:emptyFc});
        map.addLayer({id:'nyc-interchange',type:'line',source:'nyc-interchange',paint:{
            'line-color':'#f5e4aa','line-width':3,'line-dasharray':[1,1]}});
    }
    map.addSource('drawing-line', { type: 'geojson', data: emptyFc });
    map.addSource('drawing-guide',{type:'geojson',data:emptyFc});
    map.addSource('blueprint-conflicts',{type:'geojson',data:emptyFc});
    map.addSource('blueprint-speeds',{type:'geojson',data:emptyFc});
    map.addSource('blueprint-armed-handle',{type:'geojson',data:emptyFc});
    map.addLayer({id:'blueprint-conflict-fill',type:'fill',source:'blueprint-conflicts',
        paint:{'fill-color':'#d5d139','fill-opacity':.58,'fill-outline-color':'#e03f38'}});
    map.addLayer({id:'blueprint-speed-dots',type:'circle',source:'blueprint-speeds',
        paint:{'circle-color':DRAFT_EDIT_SPEED_DOT,'circle-radius':5,'circle-stroke-color':DRAFT_SPEED_DOT_OUTLINE,'circle-stroke-width':1}});
    if(!(map instanceof SchematicMap)&&map.getStyle().glyphs)map.addLayer({
        id:'blueprint-speed-label',type:'symbol',source:'blueprint-speeds',
        layout:{'text-field':['get','label'],'text-font':['Noto Sans Regular'],'text-size':11,'text-offset':[0,-1.45]},
        paint:{'text-color':'#182724','text-halo-color':'#f4ffda','text-halo-width':1.2}
    });

    map.addSource('trains', { type: 'geojson', data: trains });
    map.addSource('demand-grid', { type: 'geojson', data: emptyFc });
    map.addSource('journey-points', { type: 'geojson', data: emptyFc });
    map.addSource('journey-route', { type: 'geojson', data: emptyFc });
    map.addSource('journey-walk', { type: 'geojson', data: emptyFc });
    map.addSource('journey-road',{type:'geojson',data:emptyFc});
    map.addSource('journey-full-walk',{type:'geojson',data:emptyFc});
    map.addSource('station-ridership-labels', { type: 'geojson', data: emptyFc });

    simulationWorker.postMessage({ type: 'GET_DEMAND_GRID' });

    // --- LAYERS ---
    map.addLayer({
        id: 'demand-bubbles', type: 'circle', source: 'demand-grid',
        layout: { visibility: 'none' },
        paint: {
            'circle-radius': [ 'interpolate', ['linear'], ['get', 'demand'], 50, 10, 200, 30 ],
            'circle-color': [ 'interpolate', ['linear'], ['get', 'demand'], 50, '#663399', 200, '#F39C12' ],
            'circle-opacity': 0.7,
        },
    });

    map.addLayer({
        id: 'lines-glow', type: 'line', source: 'lines',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 
            'line-color': ['get', 'color'], 
            'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 10, 7],
            'line-opacity': ['case', ['boolean', ['feature-state', 'selected'], false], 0.6, 0.4]
        },
    });
    map.addLayer({
        id: 'lines-main', type: 'line', source: 'lines',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 
            'line-color': ['get', 'color'], 
            'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 5, 3],
            'line-offset': ['case', ['has','sharedWith'], 4, 0]
        },
    });
    map.addLayer({
        id: 'lines-depth', type: 'line', source: 'lines',
        layout: { 'line-join': 'round', 'line-cap': 'round', visibility: 'none' },
        paint: {
            'line-width': 4,
            'line-color':['case',
                ['all',['==',['typeof',['get','elevation']],'number'],['<=',['abs',['number',['get','elevation'],0]],Number.MAX_VALUE]],
                ['step',['get','elevation'],...TRACK_ELEVATION_STOPS],UNKNOWN_TRACK_ELEVATION_COLOR],
        },
    });
    map.addLayer({id:'lines-speed',type:'line',source:'lines-speed',layout:{visibility:'none','line-cap':'round','line-join':'round'},
        // Preserve the Normal Street separation; these features still share one physical alignment.
        paint:{'line-color':['get','color'],'line-width':3,'line-offset':['case',['has','sharedWith'],4,0]}});
    map.addLayer({
        id: 'station-queues', type: 'circle', source: 'stations',
        paint: {
            'circle-radius': [ 'interpolate', ['linear'], ['coalesce', ['feature-state', 'queueSize'], 0], 0, 0, 1, 3, 50, 10, 200, 18 ],
            'circle-color': '#F39C12',
            'circle-opacity': ['case', ['>', ['coalesce', ['feature-state', 'queueSize'], 0], 0], 0.6, 0 ],
            'circle-blur': 0.5,
        }
    });
    map.addLayer({id:'station-selected',type:'circle',source:'stations',
        paint:{'circle-radius':11,'circle-color':'#59ae98',
            'circle-opacity':['case',['boolean',['feature-state','selected'],false],.58,0]}});
    map.addLayer({
        id: 'stations-halo', type: 'circle', source: 'stations',
        paint: {
            'circle-radius': 9, 'circle-color': '#FFFFFF',
            'circle-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.8, 0],
            'circle-stroke-color': '#172d3b', 'circle-stroke-width': 1.5,
            'circle-stroke-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0],
        },
    });
    map.addLayer({
        id: 'stations-points', type: 'circle', source: 'stations',
        paint: { 'circle-radius': 5, 'circle-color': '#fffdf6', 'circle-stroke-width': 1.5, 'circle-stroke-color': '#142935' }
    });
    if(!(map instanceof SchematicMap)&&map.getStyle().glyphs)map.addLayer({
        id:'station-names',type:'symbol',source:'stations',
        layout:{'text-field':['get','name'],'text-font':['Noto Sans Regular'],'text-size':11,'text-offset':[0,-1.45]},
        paint:{'text-color':'#132837','text-halo-color':'#fffaf0','text-halo-width':1.7}
    });
    if(!(map instanceof SchematicMap))map.addLayer({
        id:'station-ridership-circles',type:'circle',source:'station-ridership-labels',layout:{visibility:'none'},
        paint:{'circle-color':'#c03737','circle-opacity':.80,'circle-stroke-width':2,'circle-stroke-color':'#211519',
            'circle-radius':['interpolate',['linear'],['get','riders'],0,4,50,8,250,14,2000,25,50000,43]}
    });
    if (map instanceof SchematicMap||map.getStyle().glyphs) map.addLayer({
        id: 'station-ridership-labels', type: 'symbol', source: 'station-ridership-labels',
        layout: {
            'visibility': 'none', 'text-field': ['to-string', ['get', 'ridership']],
            'text-font': ['Noto Sans Regular'], 'text-size': 12,
            'text-offset': [0, 1.5], 'text-allow-overlap': true,
        },
        paint: { 'text-color': '#000', 'text-halo-color': '#fff', 'text-halo-width': 1.5 }
    });
    map.addLayer({id:'drawing-guide-layer',type:'line',source:'drawing-guide',paint:{'line-color':'#5396a0','line-width':2,'line-dasharray':[2,3]}});
    map.getCanvas().addEventListener('pointerleave',()=>{
        if(mode!=='draw-track')return;
        clearStationHover();
        updateDataSource('drawing-guide',{type:'FeatureCollection',features:[]});
    });
    map.addLayer({
        id: 'drawing-layer-main', type: 'line', source: 'drawing-line',
        filter:['!=',['get','editOnly'],true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#00766b', 'line-width': 4 },
    });
    map.addLayer({id:'drawing-layer-edit-guide',type:'line',source:'drawing-line',filter:['==',['get','editOnly'],true],
        layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#9a4d39','line-width':2,'line-dasharray':[2.5,2]}});
    map.addLayer({id:'blueprint-armed-handle',type:'circle',source:'blueprint-armed-handle',
        paint:{'circle-radius':7,'circle-color':'#19332e','circle-stroke-color':'#ffe581','circle-stroke-width':2,
            'circle-pitch-alignment':'viewport','circle-pitch-scale':'viewport'}});
    if(map instanceof SchematicMap){
        map.addLayer({id:'trains-layer',source:'trains'});
    }else{
        const sprite=document.createElement('canvas');
        sprite.width=36;sprite.height=20;
        const dc=sprite.getContext('2d');
        if(dc){
            dc.beginPath();dc.roundRect(2,3,32,14,5);
            dc.fillStyle='#fffdf6';dc.fill();dc.lineWidth=2;dc.strokeStyle='#1c3340';dc.stroke();
            dc.fillStyle='#315a69';for(const x of [10,17,24])dc.fillRect(x-2,7,4,6);
            map.addImage('transit-train',dc.getImageData(0,0,36,20),{pixelRatio:2});
            map.addLayer({id:'trains-layer',type:'symbol',source:'trains',layout:{
                'icon-image':'transit-train','icon-allow-overlap':true,'icon-ignore-placement':true,
                'icon-rotate':['coalesce',['get','bearing'],0],'icon-rotation-alignment':'map'}});
        }else map.addLayer({id:'trains-layer',type:'circle',source:'trains',paint:{'circle-radius':5,'circle-color':'#007B6B'}});
    }
    map.addLayer({
        id: 'journey-route', type: 'line', source: 'journey-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['coalesce',['get','color'],'#397979'], 'line-width': 7 }
    });
    map.addLayer({id:'journey-road',type:'line',source:'journey-road',paint:{'line-color':'#935522','line-width':4,'line-dasharray':[2,1]}});
    map.addLayer({id:'journey-full-walk',type:'line',source:'journey-full-walk',paint:{'line-color':'#3f744a','line-width':4,'line-dasharray':[1,1.4]}});
    map.addLayer({id:'journey-walk',type:'line',source:'journey-walk',
        paint:{'line-color':'#213543','line-width':4,'line-dasharray':[0.7,1.2]}});
    map.addLayer({
        id: 'journey-points', type: 'circle', source: 'journey-points',
        paint: { 'circle-radius': 8, 'circle-stroke-width': 2, 'circle-stroke-color': '#fff',
            'circle-color': ['match', ['get', 'type'], 'origin', '#34C759', 'destination', '#FF3B30', '#777'] }
    });
}

function readMapSetting(key:string) {
    try { return localStorage.getItem(key); } catch { return null; }
}
let disposeNycBuildingViewport:(()=>void)|undefined;
function stopNycBuildingViewport(){
    disposeNycBuildingViewport?.();
    disposeNycBuildingViewport=undefined;
}
let mapGeneration = 0;
let pendingMapView: MapView|null=null;
let pendingFittedService:FittedServiceHandoff|null=null;
const journeyMapSourceIds=['journey-points','journey-walk','journey-route','journey-road','journey-full-walk'] as const;
type DrawnJourneyLayers=[typeof journeyMapSourceIds[number],FeatureCollection<Point|LineString>][];
let pendingJourneyMap:{owner:NonNullable<ReturnType<typeof settledJourneyMapOwner>>;sources:DrawnJourneyLayers}|null=null;
function settledJourneyMapOwner(){
    if(leftPanelMode!=='journey-planner'||mode!=='none'||cohortOverlayActive||!journeyResult||!journeyOrigin||!journeyDestination||
        tripChecking||tripNeedsRefresh)return null;
    return [ACTIVE_CITY,journeyRequest,journeyOrigin,journeyDestination,...journeyOrigin.coordinates,...journeyDestination.coordinates,
        journeyResult,driveVisible,driveResult,fullWalkVisible,fullWalk] as const;
}
function rememberDrawnJourneyMap(){
    pendingJourneyMap=null;
    const owner=settledJourneyMapOwner();
    if(!owner)return;
    const sources:DrawnJourneyLayers=[];
    try{
        for(const id of journeyMapSourceIds){
            if(id==='journey-road'&&(!driveVisible||driveResult?.state!=='routed')||
                id==='journey-full-walk'&&(!fullWalkVisible||fullWalk?.state!=='routed')||
                (id==='journey-route'||id==='journey-walk')&&!journeyResult?.route)continue;
            const layer=map?.getLayer(id);
            if(!layer)return;
            const simple=map instanceof SchematicMap;
            if((simple?layer.layout?.visibility:map.getLayoutProperty(id,'visibility'))==='none')continue;
            const source=map.getSource(id);
            // Native's public serialization exposes its in-memory GeoJSON without fetching it.
            const data=simple?source?.data:source?.serialize?.()?.data;
            if(data?.type!=='FeatureCollection'||!Array.isArray(data.features)||
                data.features.some(f=>f?.geometry?.type!==(id==='journey-points'?'Point':'LineString')||
                    !Array.isArray(f.geometry.coordinates)||f.geometry.coordinates.length<2))return;
            if(data.features.length)sources.push([id,data]);
        }
    }catch{return;}
    if(sources.some(([id])=>id!=='journey-points'))pendingJourneyMap={owner,sources};
}
function restoreDrawnJourneyMap(){
    const pending=pendingJourneyMap;pendingJourneyMap=null;
    if(!pending||panelOpen)return;
    const owner=settledJourneyMapOwner();
    if(!owner||owner.length!==pending.owner.length||owner.some((part,i)=>part!==pending.owner[i]))return;
    for(const [id,data] of pending.sources)updateDataSource(id,data);
}
let prefetchingStreet=false;
let streetRendererHost:HTMLElement|undefined;
let cancelPendingCanvasFocus:(()=>void)|null=null;
function canTransferCanvasFocus(){
    return document.hasFocus()&&document.visibilityState!=='hidden'&&
        !document.querySelector('dialog[open],.modal-backdrop[style*="flex"]');
}
function rememberRetiringCanvasFocus(renderer:typeof map){
    const canvas=renderer?.getCanvas?.();
    if(!canvas||document.activeElement!==canvas)return;
    cancelPendingCanvasFocus?.();
    if(!canTransferCanvasFocus())return;
    // A replacement can take time to start. Any intervening user ownership wins.
    const cancel=()=>{
        document.removeEventListener('focusin',onFocus,true);
        document.removeEventListener('pointerdown',cancel,true);
        document.removeEventListener('visibilitychange',onVisibility);
        window.removeEventListener('blur',cancel);
        if(cancelPendingCanvasFocus===cancel)cancelPendingCanvasFocus=null;
    };
    const onFocus=(event:FocusEvent)=>{
        if(event.target!==document.body&&event.target!==document.documentElement)cancel();
    };
    const onVisibility=()=>{if(document.visibilityState==='hidden')cancel();};
    cancelPendingCanvasFocus=cancel;
    document.addEventListener('focusin',onFocus,true);
    document.addEventListener('pointerdown',cancel,true);
    document.addEventListener('visibilitychange',onVisibility);
    window.addEventListener('blur',cancel);
}
function restoreReadyCanvasFocus(renderer:typeof map){
    if(!cancelPendingCanvasFocus||renderer!==map||uiContainer.dataset.mapReady!=='true')return;
    cancelPendingCanvasFocus();
    const active=document.activeElement,canvas=renderer?.getCanvas?.();
    if((active&&active!==document.body&&active!==document.documentElement)||!canTransferCanvasFocus()||
       !canvas?.isConnected||canvas.tabIndex<0||canvas.closest('[inert]'))return;
    canvas.focus({preventScroll:true});
}
function syncRendererButton(){
    const waiting=prefetchingStreet||uiContainer.dataset.mapReady!=='true';
    mapModeButton.textContent=waiting?'Loading map…':map instanceof SchematicMap?'Street map':'City atlas';
    if(waiting){mapModeButton.setAttribute('aria-busy','true');mapModeButton.setAttribute('aria-disabled','true');}
    else{mapModeButton.removeAttribute('aria-busy');mapModeButton.removeAttribute('aria-disabled');}
}
async function switchMapRenderer(event?:MouseEvent){
    if(prefetchingStreet||uiContainer.dataset.mapReady!=='true')return;
    const owned=event?.isTrusted&&event.currentTarget===mapModeButton&&!ordinaryResetComplete&&!RUSH_MODE&&!ARL_MODE&&
        visibleLayerControl(mapModeButton)&&getComputedStyle(mapModeButton).visibility==='visible'&&
        !document.querySelector('dialog[open],.modal-backdrop[style*="flex"]');
    if(!(map instanceof SchematicMap)){
        // An explicit, visible City atlas action may recover the ready Street it is about to replace.
        startSchematic(owned?map:undefined);return;
    }
    const current=map,generation=mapGeneration;
    const streetSwitch=owned&&simulationWorker&&current.getSource('lines')?{generation,renderer:current,worker:simulationWorker}:undefined;
    prefetchingStreet=true;syncRendererButton();
    try{
        // Keep Canvas usable during the network wait. Capture its latest camera only on an actual swap.
        const prepared=readMapSetting('mapStyleUrl')||await loadPublicBasemap(null);
        if(map!==current||mapGeneration!==generation)return;
        if(!prepared){
            showBanner('Street map could not load. The city atlas is still active.','map-mode-fallback','info-banner');
            return;
        }
        const started=await initMap(true,prepared,current,undefined,streetSwitch);
        if(!started&&map===current)
            showBanner('Street rendering could not start. The city atlas is still active.','map-mode-fallback','info-banner');
    }finally{
        prefetchingStreet=false;syncRendererButton();
    }
}
function rememberRendererView(keepCapturedJourney=false){
    if(uiContainer.dataset.mapReady!=='true')return;
    if(!keepCapturedJourney)rememberDrawnJourneyMap();
    if(leftPanelMode==='demand-details'&&panelOpen)rememberDrawnCohortMap();
    const view=captureMapView(map);
    if(view)pendingMapView=view;
    if(map instanceof SchematicMap){
        const points=selectedLineId===null?null:map.fittedTerminalPoints?.(selectedLineId);
        const line=points?.length?lines.features.find(f=>f.id===selectedLineId):undefined;
        pendingFittedService=view&&line&&points?rememberFittedService(line,points,stations.features,view):null;
    }else if(pendingFittedService&&!sameHandoffCamera(pendingFittedService.view,view))pendingFittedService=null;
}
function restoreRendererContext(){
    if(!map)return;
    if(pendingMapView){
        const view=pendingMapView;
        // Native controls apply their own valid zoom/pitch range. Canvas applies its own limits.
        try{map.jumpTo(view);pendingMapView=null;}catch{}
    }
    if(selectedStationId!==null&&stations.features.some(f=>f.id===selectedStationId)){
        map.setFeatureState({source:'stations',id:selectedStationId},{selected:true});
    }
    if(selectedLineId!==null&&lines.features.some(f=>f.id===selectedLineId)){
        map.setFeatureState({source:'lines',id:selectedLineId},{selected:true});
    }
    const fit=pendingFittedService;
    if(fit){
        const line=lines.features.find(f=>f.id===selectedLineId);
        const terminals=currentFittedTerminals(fit,line,stations.features,captureMapView(map));
        if(!terminals||map instanceof SchematicMap){
            pendingFittedService=null;
            if(terminals&&map instanceof SchematicMap)map.restoreFittedTerminalPriority(fit.lineId,terminals);
        }
    }
    const tilt=document.getElementById('atlas-camera-mode');
    if(tilt){
        const enabled=(map.getPitch?.()??0)>=1;
        tilt.textContent=enabled?'2D':'3D';tilt.setAttribute('aria-pressed',String(enabled));
    }
}
function initializeLayers(keepCapturedJourney=false,earlyRun?:EarlyArlRun|null) {
    if (!map || map.getSource('lines')) return;
    const scene=map;
    // Source replacement during a style reload must not recenter the current viewport either.
    // A validated retry already captured its Journey from the old sources.
    rememberRendererView(keepCapturedJourney);
    setupMapLayers();
    const readyRidershipSource=scene.getSource('station-ridership-labels');
    mapQueueSignature=''; // A new source has not seen the last Service observation.
    refreshSix();
    handleLayerToggle();
    paintStationQueueHalos({},currentStationQueues()??{});
    watchNycBuildingViewport(map);
    updateDrawingUIState();
    practiceButton.disabled = NYC_MODE;
    demoButton.disabled = NYC_MODE&&nycDemandState!=='ready';expressDemoButton.disabled=false;blueCorridorButton.disabled=false;
    uiContainer.dataset.mapReady = 'true';
    const saveNow=document.querySelector<HTMLButtonElement>('#save-now-btn');
    if(saveNow)saveNow.disabled=false;
    renderFirstService();
    if(NYC_MODE&&lines.features.length)fitCityCorridor();
    if(ARL_MODE&&lines.features.length)fitArlOpeningMap(scene,earlyRun);
    if(RUSH_MODE){
        const bounds=new maplibregl.LngLatBounds();
        for(const stop of CORRIDOR)bounds.extend(stop.coords as [number,number]);
        const phone=matchMedia('(max-width:700px)').matches;
        map.fitBounds(bounds,{padding:phone?{top:125,bottom:421,left:30,right:30}:{top:115,bottom:150,left:345,right:100},duration:0});
    }
    restoreRendererContext();
    syncJourneyFitCapability();
    if(panelOpen&&leftPanelMode==='journey-planner'){
        // Renderer sources were recreated. Redraw this open plan without replanning or stealing focus.
        mapCurrentJourneyPaths();
        mapJourneyPoints();
    }
    restoreDrawnJourneyMap();
    if(leftPanelMode==='demand-details'&&panelOpen)restoreDrawnCohortMap();
    syncRendererButton();
    restoreReadyCanvasFocus(map);
    if(map===scene&&readyRidershipSource&&scene.getSource('station-ridership-labels')===readyRidershipSource&&
        panelOpen&&leftPanelMode==='route-details'&&mapRidership&&mode==='none'&&selectedLineId!==null&&
        inspectorTelemetry?.revision===simulationRevision&&inspectorTelemetry.line?.id===selectedLineId&&
        !document.querySelector('dialog[open],.modal-backdrop[style*="flex"]')){
        const line=lines.features.find(feature=>feature.id===selectedLineId);
        if(line)publishServiceRidership(line,serviceStopPattern(line).stationsOnLine);
    }
}
function removeActiveRenderer(){
    trackAnchorCue=undefined;
    const previous=map,host=streetRendererHost;
    rememberRetiringCanvasFocus(previous);
    stopNycBuildingViewport();
    map=undefined;streetRendererHost=undefined;
    try{previous?.remove();}catch{}finally{host?.remove();}
}
type PendingRendererFailure={generation:number;renderer:typeof map;worker:typeof simulationWorker};
function startSchematic(previousStreet?:maplibregl.Map,replacementFailure?:PendingRendererFailure,readyTileWorker?:Worker) {
    const ownedReplacementLoss=!!replacementFailure&&replacementFailure.generation===mapGeneration&&replacementFailure.renderer===map&&
        replacementFailure.worker===simulationWorker&&!ordinaryResetComplete&&!RUSH_MODE&&!ARL_MODE&&
        uiContainer.dataset.mapReady==='false';
    // An inserted native renderer could already own user camera input; only a direct first Canvas is eligible.
    const earlyRun=ARL_MODE&&earlyArlRun&&!map&&earlyArlRun.generation===mapGeneration?earlyArlRun:null;
    if(ARL_MODE&&earlyArlRun)earlyArlRun=null;
    const generation=++mapGeneration;
    if (map instanceof SchematicMap) return;
    const tileWorkerStillOwned=()=>!readyTileWorker||readyTileWorker===simulationWorker&&!ordinaryResetComplete;
    const ownedStreetLoss=!!previousStreet&&map===previousStreet&&!RUSH_MODE&&!ARL_MODE&&tileWorkerStillOwned()&&
        uiContainer.dataset.mapReady==='true'&&!!previousStreet.getSource('lines');
    const pauseIfUnavailable=ownedStreetLoss&&isPlaying;
    const ownsReplacementFailure=()=>ownedReplacementLoss&&replacementFailure?.worker===simulationWorker&&!ordinaryResetComplete;
    rememberRendererView();
    const continuingView=pendingMapView!==null;
    uiContainer.dataset.mapReady='false';
    removePracticeSites();
    removeActiveRenderer();
    preferredBasemapLoaded=false;
    try {
        map=new SchematicMap(document.querySelector<HTMLElement>('#map')!);
        document.getElementById('map-unavailable')?.remove();
        for (const surface of Array.from(uiContainer.children)) (surface as HTMLElement).inert=false;
        map.on('click',event=>{if(!ordinaryResetComplete)onMapClick(event);});map.on('mousemove',onMapMouseMove);
        const renderer:SchematicMap=map;
        const clearBuildPointerFeedback=()=>{
            if(map!==renderer||mode!=='draw-track')return;
            // The camera moved under a stationary pointer. Don't advertise the old snap.
            clearStationHover();
            const cursor=renderer.getCanvas().style;
            if(cursor.cursor==='pointer')cursor.cursor='crosshair';
            const guide=renderer.getSource('drawing-guide');
            if(guide&&'geometry' in guide.data)updateDataSource('drawing-guide',{type:'FeatureCollection',features:[]});
        };
        renderer.onKeyboardPan=clearBuildPointerFeedback;
        const recheckBuildPointerFeedback=(releasedPointer?:{x:number;y:number})=>{
            if(map!==renderer||mode!=='draw-track')return;
            const guide=renderer.getSource('drawing-guide')?.data;
            if(!guide||!('geometry' in guide)||guide.geometry.type!=='LineString'||guide.geometry.coordinates.length!==2)return;
            const pointer=releasedPointer??renderer.stationaryPointerForKeyboard();
            if(!pointer)return;
            const snapped=nearestBuildStation(pointer);
            const target=snapped?.geometry.coordinates??renderer.unproject(pointer);
            // At the focal point, an actual orbit or zoom can leave the shown snap correct.
            if((snapped?.id??null)===hoveredStationId&&turfDistance(guide.geometry.coordinates[1],target)<.001)return;
            clearBuildPointerFeedback();
        };
        renderer.onKeyboardOrbitOrZoom=recheckBuildPointerFeedback;
        renderer.onWheelZoom=recheckBuildPointerFeedback;
        renderer.onPointerOrbitRelease=recheckBuildPointerFeedback;
        uiContainer.dataset.mapMode='simple';
        mapModeButton.disabled=false;
        // Outside NYC there is no building-viewport listener to update this control.
        if(!NYC_MODE&&!RUSH_MODE&&!ARL_MODE)renderer.on('moveend',()=>{
            if(map!==renderer)return;
            const control=document.getElementById('atlas-camera-mode');
            if(!control)return;
            const pitched=renderer.getPitch()>=1;
            const action=pitched?'2D':'3D',pressed=String(pitched);
            if(control.textContent!==action)control.textContent=action;
            if(control.getAttribute('aria-pressed')!==pressed)control.setAttribute('aria-pressed',pressed);
        });
        initializeLayers(false,earlyRun);
        if(!continuingView&&NYC_MODE&&matchMedia('(min-width:901px)').matches&&map.setSceneView){
            map.setSceneView(lines.features.length?{pitch:40,bearing:0}:
                {center:[-73.9903,40.735],zoomScale:57000,pitch:45,bearing:-19});
            const camera=document.getElementById('atlas-camera-mode');
            if(camera){camera.textContent='2D';camera.setAttribute('aria-pressed','true');}
        }
        updateApiBanner();
    } catch(error) {
        const terminalCanvasLoss=(ownedStreetLoss&&tileWorkerStillOwned()||ownsReplacementFailure())&&generation===mapGeneration&&!map&&
            error instanceof Error&&error.message==='Canvas unavailable';
        const stillOwned=ownedReplacementLoss?ownsReplacementFailure:readyTileWorker?tileWorkerStillOwned:undefined;
        const terminal=showMapUnavailable(terminalCanvasLoss?generation:undefined,terminalCanvasLoss?stillOwned:undefined);
        // Owned replacement recovery remains available while paused; only a live game needs a checkpoint.
        if((pauseIfUnavailable&&tileWorkerStillOwned()||ownsReplacementFailure())&&isPlaying&&terminalCanvasLoss&&generation===mapGeneration&&!map&&terminal&&
            uiContainer.dataset.mapReady==='false'&&document.getElementById('map-unavailable')===terminal)
            setPlaying(false);
    }
}

type RendererReloadOwner={generation:number;renderer:NonNullable<typeof map>;worker:typeof simulationWorker};
let pendingRendererReload:{generation:number;renderer:typeof map;owner:RendererReloadOwner}|null=null;
async function reloadMap(errorMessage?: string,preferStreet=false,from?:'settings',explicit=false) {
    const departing=map,pending=pendingRendererReload;
    const takingSettings=from==='settings'&&!ordinaryResetComplete&&!RUSH_MODE&&!ARL_MODE;
    let owner:RendererReloadOwner|undefined;
    if(takingSettings&&isPlaying&&uiContainer.dataset.mapReady==='true'&&departing?.getSource('lines')){
        owner={generation:mapGeneration,renderer:departing,worker:simulationWorker};
    }else if(takingSettings&&explicit&&uiContainer.dataset.mapReady==='false'&&pending?.generation===mapGeneration&&
        pending.renderer===departing&&pending.owner.worker===simulationWorker){
        // Only an explicit Settings save may supersede the current still-loading owned attempt.
        owner={...pending.owner,generation:mapGeneration};
    }
    rememberRendererView();
    uiContainer.dataset.mapReady='false';
    removePracticeSites();
    removeActiveRenderer();
    await initMap(preferStreet,undefined,undefined,owner);
    updateApiBanner();
    if (errorMessage) {
        showErrorBanner(errorMessage);
        showApiConfigPanel();
    }
}

function showMapUnavailable(recoveryGeneration?:number,recoveryStillOwned?:()=>boolean) {
    stopNycBuildingViewport();
    cancelPendingCanvasFocus?.();
    if (document.getElementById('map-unavailable')) return;
    uiContainer.dataset.mapReady = 'false';
    const notice = document.createElement('section');
    notice.id = 'map-unavailable';
    notice.setAttribute('aria-labelledby', 'map-unavailable-title');
    const canExport=recoveryGeneration!==undefined&&(lines.features.length>0||stations.features.length>0);
    const reloadAdvice=canExport
        ? '<p id="map-recovery-reload-note">Reload may open an earlier save. Export your layout first to keep the current tracks and stations.</p>'
        : '<p>Reload to try again.</p>';
    notice.innerHTML = '<p class="map-error-kicker">METRO ATLAS</p><h1 id="map-unavailable-title">The built-in map couldn’t start.</h1>'+
        reloadAdvice+'<button type="button">Reload map</button>';
    const reload=notice.querySelector('button')!;
    reload.onclick=()=>location.reload();
    if(canExport){
        reload.setAttribute('aria-describedby','map-recovery-reload-note');
        notice.dataset.layoutRecovery='true';
        const exportButton=document.createElement('button');
        exportButton.type='button';
        exportButton.textContent='Export layout';
        const status=document.createElement('p');
        status.id='map-recovery-export-status';
        status.className='local-draft-note';
        status.setAttribute('role','status');
        status.textContent='The export does not include balance, clock or unfinished track.';
        exportButton.setAttribute('aria-describedby',status.id);
        exportButton.onclick=event=>{
            if(!event.isTrusted||event.currentTarget!==exportButton||recoveryGeneration!==mapGeneration||map||
                uiContainer.dataset.mapReady!=='false'||document.getElementById('map-unavailable')!==notice||
                !exportButton.isConnected||!notice.contains(exportButton)||recoveryStillOwned&&!recoveryStillOwned())return;
            try{
                const copy=currentLayout();
                if(!copy.lines.length&&!copy.stations.length){
                    status.textContent='There is no built layout to export.';return;
                }
                handleExportScenario(status,copy);
            }catch{status.textContent='Could not request a layout download.';}
        };
        notice.append(' ',exportButton,status);
    }
    uiContainer.appendChild(notice);
    for (const surface of Array.from(uiContainer.children)) {
        if (surface !== notice) (surface as HTMLElement).inert = true;
    }
    reload.focus();
    return notice;
}

async function loadPublicBasemap(fallback: unknown) {
    preferredBasemapLoaded = false;
    try {
        const response = await fetch(OPENFREEMAP_STYLE, {signal: AbortSignal.timeout(4500)});
        if (!response.ok) return fallback;
        const style = await response.json();
        if (style?.version === 8 && style?.sources?.openmaptiles && Array.isArray(style.layers)) {
            preferredBasemapLoaded = true;
            const fills:Record<string,string>={park:'#dbe6ca',landcover_wood:'#dbe6ca',landcover_grass:'#e4ecd4',
                landuse_residential:'#f5f0e3',water:'#9bbeca',building:'#e9e2d3'};
            style.layers=style.layers.filter((layer:any)=>!/^poi|^airport_label/i.test(layer.id))
                .map((layer:any)=>layer.id==='background'?{...layer,paint:{...layer.paint,'background-color':'#f7f2e7'}}
                    :layer.type==='fill'&&fills[layer.id]?{...layer,paint:{...layer.paint,'fill-color':fills[layer.id]}}:layer);
            return style;
        }
    } catch {}
    return fallback;
}

async function initMap(preferStreet=false,preparedStyle?:unknown,preserveSimple?:SchematicMap,settingsOwner?:RendererReloadOwner,
    streetSwitch?:{generation:number;renderer:SchematicMap;worker:NonNullable<typeof simulationWorker>}):Promise<boolean>{
    const inherited=settingsOwner&&settingsOwner.generation===mapGeneration&&settingsOwner.renderer!==map&&
        settingsOwner.worker===simulationWorker&&!map&&!preserveSimple?settingsOwner:null;
    const generation=++mapGeneration;
    let replacing=inherited?{generation,renderer:map,owner:inherited}:null;
    pendingRendererReload=replacing;
    const useSimple=(failed?:maplibregl.Map,readyTileWorker?:Worker)=>{
        const failure=replacing&&pendingRendererReload===replacing&&generation===mapGeneration&&
            replacing.renderer===map&&replacing.owner.worker===simulationWorker?{generation,renderer:map,worker:simulationWorker}:undefined;
        if(pendingRendererReload===replacing)pendingRendererReload=null;
        startSchematic(failed,failure,readyTileWorker);
    };
    if(!preserveSimple){
        uiContainer.dataset.mapReady='false';syncRendererButton();
        practiceButton.disabled=true;demoButton.disabled=true;expressDemoButton.disabled=true;blueCorridorButton.disabled=true;
        const saveNow=document.querySelector<HTMLButtonElement>('#save-now-btn');
        if(saveNow)saveNow.disabled=true;
    }
    if(!preferStreet&&new URLSearchParams(location.search).get('map')!=='street'&&!readMapSetting('mapStyleUrl')){useSimple();return false;}
    const styleUrl=readMapSetting('mapStyleUrl');
    const accessToken=readMapSetting('mapAccessToken');
    let mapStyle:any=preparedStyle ?? (styleUrl || await loadPublicBasemap(null));
    if(generation!==mapGeneration||preserveSimple&&map!==preserveSimple)return false;
    if(!mapStyle){if(!preserveSimple)useSimple();return false;}
    let transformRequest:any;
    if(styleUrl&&accessToken) {
        try {
            const origin=new URL(styleUrl,location.href).origin;
            transformRequest=(url:string)=>{
                const target=new URL(url,location.href);
                if(target.origin!==origin||!['http:','https:'].includes(target.protocol)) return {url};
                target.searchParams.set('access_token',accessToken);
                return {url:target.href};
            };
        } catch {}
    }
    // MapLibre can append its canvas before WebGL construction throws. Give it an
    // owned child so its failure/removal never clears the app map or old Canvas.
    const host=document.createElement('div');
    host.className='street-renderer-host';
    Object.assign(host.style,{position:'absolute',inset:'0',visibility:'hidden'});
    document.getElementById('map')!.append(host);
    let instance:maplibregl.Map;
    try{instance=new maplibregl.Map({container:host,style:mapStyle,center:[...CITY.center],zoom:11,
        pitch:styleUrl?45:0,antialias:false,transformRequest});}
    catch{
        host.remove();
        if(!preserveSimple)useSimple();
        return false;
    }
    // Only an explicit ordinary switch that really retires its current ready Canvas can carry recovery.
    const recoverStreetSwitch=!!streetSwitch&&streetSwitch.renderer===preserveSimple&&map===preserveSimple&&
        streetSwitch.generation+1===generation&&generation===mapGeneration&&streetSwitch.worker===simulationWorker&&
        uiContainer.dataset.mapReady==='true'&&!ordinaryResetComplete&&!!preserveSimple.getSource('lines');
    if(preserveSimple){
        rememberRendererView();removePracticeSites();
        rememberRetiringCanvasFocus(preserveSimple);
        stopNycBuildingViewport();
        try{preserveSimple.remove();}catch{}
        uiContainer.dataset.mapReady='false';
    }
    if(recoverStreetSwitch&&map===preserveSimple&&generation===mapGeneration&&streetSwitch.worker===simulationWorker){
        // An installed signed Street candidate may hand the same recovery to a subsequent explicit Settings save.
        replacing={generation,renderer:instance,owner:streetSwitch};
        pendingRendererReload=replacing;
    }
    map=instance;streetRendererHost=host;host.style.visibility='';
    if(replacing&&pendingRendererReload===replacing)replacing.renderer=instance;
    uiContainer.dataset.mapMode='street';mapModeButton.disabled=false;syncRendererButton();
    updateApiBanner();
    const current=()=>map===instance&&generation===mapGeneration;
    const installedWorker=simulationWorker;
    let readyRails:ReturnType<typeof instance.getSource>;
    const useSimpleAfterTileFailure=()=>{
        if(!current())return;
        const owned=!!installedWorker&&installedWorker===simulationWorker&&!!readyRails&&uiContainer.dataset.mapReady==='true'&&
            !ordinaryResetComplete&&!RUSH_MODE&&!ARL_MODE&&instance.getSource('lines')===readyRails;
        useSimple(owned?instance:undefined,owned?installedWorker:undefined);
    };
    let fitCheckReady=false;
    let styleRetryJourney:{drawn:NonNullable<typeof pendingJourneyMap>;station:typeof selectedStationId;line:typeof selectedLineId}|null=null;
    const ready=()=>{
        if(!current())return;
        const retry=styleRetryJourney;styleRetryJourney=null;
        const restoreRetry=!!retry&&pendingJourneyMap===retry.drawn&&!panelOpen&&selectedStationId===retry.station&&selectedLineId===retry.line&&
            !instance.getSource('journey-points')&&!document.querySelector('dialog[open],.modal-backdrop[style*="flex"]');
        if(retry&&!restoreRetry&&pendingJourneyMap===retry.drawn)pendingJourneyMap=null;
        fitCheckReady=false;
        initializeLayers(restoreRetry);
        if(current()&&uiContainer.dataset.mapReady==='true'){
            if(pendingRendererReload===replacing)pendingRendererReload=null;
            // Only a completed setup on this renderer can authorize a later terminal tile fallback.
            readyRails=instance.getSource('lines');
        }
        fitCheckReady=true;
    };
    instance.on('style.load',ready);instance.on('load',ready);
    instance.on('moveend',()=>{
        if(current()&&fitCheckReady&&pendingFittedService&&!sameHandoffCamera(pendingFittedService.view,captureMapView(instance)))
            pendingFittedService=null;
    });
    instance.on('click',event=>{if(!ordinaryResetComplete)onMapClick(event);});instance.on('mousemove',onMapMouseMove);
    instance.on('webglcontextlost',()=>{if(current())useSimple(instance);});
    let labelsDisabled=false, tileErrors=0, sourceLoaded=false;
    instance.on('sourcedata',(e:any)=>{
        if(current()&&e.sourceId==='openmaptiles'&&e.tile?.state==='loaded')sourceLoaded=true;
    });
    instance.on('error',(e:any)=>{
        if(!current())return;
        const message=String(e.error?.message??'');
        if(!styleUrl&&!labelsDisabled&&/fonts|glyph/i.test(message)){
            labelsDisabled=true;
            const {glyphs,sprite,...base}=mapStyle;
            mapStyle={...base,layers:base.layers.filter((l:any)=>l.type!=='symbol')};
            stopNycBuildingViewport();
            if(uiContainer.dataset.mapReady==='true'&&!panelOpen&&instance.getSource('journey-points')&&
                !document.querySelector('dialog[open],.modal-backdrop[style*="flex"]')){
                // A native style retry empties these sources before the renderer reports ready again.
                rememberDrawnJourneyMap();
                if(pendingJourneyMap)styleRetryJourney={drawn:pendingJourneyMap,station:selectedStationId,line:selectedLineId};
            }
            if(leftPanelMode==='demand-details'&&panelOpen)rememberDrawnCohortMap();
            instance.setStyle(mapStyle,{diff:false});return;
        }
        if(e.sourceId==='openmaptiles' && ++tileErrors>=2) useSimpleAfterTileFailure();
    });
    setTimeout(()=>{
        if(current()&&(uiContainer.dataset.mapReady!=='true'||(!styleUrl&&!sourceLoaded&&tileErrors>0))) useSimpleAfterTileFailure();
    },7500);
    return true;
}

function initSimulationWorker() {
    simulationWorker = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });

    // Career must be enabled before SET_CITY initializes New York's clock.
    if(CAREER_MODE)simulationWorker.postMessage({type:'SET_CAREER'});
    simulationWorker.postMessage({type:'SET_CITY',payload:{city:ACTIVE_CITY}});
    if(!CAREER_MODE&&NYC_MODE)simulationWorker.postMessage({type:'RESTORE_PROGRESS',payload:simulationProgress});
    type ServiceRenderScope={
        lineId:number|string;revision:number;observation:InspectorTelemetry;context:typeof stationService;
        panel:HTMLDivElement;scene:typeof map;source:unknown;
    };
    const canPairServiceRender=()=>panelOpen&&leftPanelMode==='route-details'&&isPlaying&&!mapRidership&&
        !CAREER_MODE&&!RUSH_MODE&&!ARL_MODE;
    const sameServiceRenderScope=(p:ServiceRenderScope)=>canPairServiceRender()&&
        selectedLineId===p.lineId&&simulationRevision===p.revision&&inspectorTelemetry===p.observation&&
        stationService===p.context&&routeDetailsPanel===p.panel&&p.panel.isConnected&&map===p.scene&&
        p.scene.getSource('lines')===p.source;
    let pairedServiceTick:{at:number;render:number;target:HTMLElement;scope:ServiceRenderScope}|undefined;
    const owner=simulationWorker;
    simulationWorker.onmessage = (e) => {
        const { type, payload } = e.data;
        // Only the next message can own this already-rendered Service frame.
        const previousServiceTick=pairedServiceTick;
        pairedServiceTick=undefined;
        if(type==='CAREER_STOP_RESULT'){
            receiveCareerStop(owner,payload);
        } else if(type==='CAREER_TRACK_RESULT'){
            receiveCareerTrack(owner,payload);
        } else if (type === 'CHECKPOINT') {
            if (payload.revision !== simulationRevision) return;
            if(payload.reason==='pause'&&!isPlaying&&(RUSH_MODE||ARL_MODE)&&payload.progress?.simTime===simulationProgress.simTime)
                updateJourneyAge();
            simulationProgress = normalizeProgress(payload.progress);
            let latestFare:FareCents|undefined;
            const expected=payload.reason==='fare'&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE?pendingSandboxFare?.choices[0]:undefined;
            if(expected!==undefined&&pendingSandboxFare?.owner===owner&&
                owner===simulationWorker&&pendingSandboxFare.revision===simulationRevision&&
                payload.progress?.fareCents===expected){
                // The worker sends one FIFO checkpoint per accepted selection. Only the latest
                // owned choice may report the result of its existing follow-up save.
                pendingSandboxFare.choices.shift();
                if(!pendingSandboxFare.choices.length){
                    pendingSandboxFare=undefined;
                    latestFare=expected;
                }
            }
            updateProgressDisplay();
            if (payload.reason === 'pause' || payload.reason === 'build' || payload.reason === 'fare') {
                const outcome=storeLayout();
                if(latestFare!==undefined)rememberSandboxFareSave(latestFare,outcome);
            }
        } else if(type==='INSPECTOR_TELEMETRY'){
            if(payload.revision!==simulationRevision)return;
            // A watch for the previous tab may finish after selection changes.
            if(panelOpen&&leftPanelMode==='station-details'&&payload.station?.id!==selectedStationId)return;
            const rerenderLiveOnly=leftPanelMode==='route-details'&&previousServiceTick&&previousServiceTick.at===payload.at&&
                previousServiceTick.at===simulationProgress.simTime&&previousServiceTick.render===servicePanelRender&&
                payload.line?.id===previousServiceTick.scope.lineId&&sameServiceRenderScope(previousServiceTick.scope)&&
                previousServiceTick.target.isConnected&&routeDetailsPanel.querySelector('[data-observed-route]')===previousServiceTick.target;
            inspectorTelemetry=payload as InspectorTelemetry;
            const ownsReady=owner===simulationWorker&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE&&
                panelOpen&&leftPanelMode==='route-details'&&selectedLineId!==null&&
                payload.station===null&&payload.line?.id===selectedLineId&&payload.at===simulationProgress.simTime;
            if(ownsReady){
                const count=payload.line.readyForService;
                selectedReadyQueue={revision:payload.revision,at:payload.at,lineId:selectedLineId,
                    count:Number.isSafeInteger(count)&&count>=0&&count<=16_384?count:undefined,roster:payload.line,rosterOwner:owner};
            }
            if(panelOpen&&leftPanelMode==='route-details'&&!rerenderLiveOnly)renderRouteDetailsPanel();else renderLiveInspector();
        } else if(type==='NYC_EXTENDED_UNAVAILABLE'){
            const status=document.querySelector('[data-nyc-jobs]');
            if(status&&nycDemandState==='ready')status.textContent='Expanded commute data unavailable. The original demand and both lines still work.';
        } else if(type==='NYC_DATA_STATE'){
            const fareStateChanged=nycDemandState!==payload.state;
            nycDemandState=payload.state;
            // An active pack can be replaced on the same rail revision.
            nycFirstServiceAccess=undefined;
            nycFirstServiceJobs=NYC_MODE&&nycDemandState==='ready'&&Number.isSafeInteger(payload.jobs)&&payload.jobs>0?payload.jobs:undefined;
            if(uiContainer.dataset.mapReady==='true')demoButton.disabled=nycDemandState!=='ready';
            // The state can become unavailable without changing the disabled flag.
            if(uiContainer.dataset.nycCommute!==nycDemandState)uiContainer.dataset.nycCommute=nycDemandState;
            const status=document.querySelector('[data-nyc-jobs]');
            if(status)status.textContent=nycDemandState==='ready'?formatNumber(payload.jobs)+' Census job links '+(payload.extended?'across the L and 6.':'around the L.')+' These are not subway rides.':
                nycDemandState==='loading'?'Loading the New York commute sample…':'New York commute sample could not be loaded.';
            if(fareStateChanged&&NYC_MODE&&!CAREER_MODE&&routeDetailsPanel?.querySelector('[data-fare-samples]'))
                renderFareComparison(routeDetailsPanel);
            renderFirstService();
        } else if (type === 'SERVICE_STATE') {
            if(!serviceScheduleFeedback.observe(e.data.revision,simulationRevision,e.data.scheduleAck))return;
            // UPDATE_NETWORK emits its own Service snapshot before a later fleet or schedule reply.
            const reformed=!e.data.scheduleAck&&!e.data.fleetAck&&takeExpressMarkerReset(owner,e.data.revision,'service',payload);
            clearTrainsFromCurrentServiceSnapshot(payload,reformed);
            const edit=pendingFareReset;
            // Only a worker-confirmed, still-owned unused-stop edit can retain these estimates.
            const observation=e.data.retainedFareComparison;
            const retained=(observation?.catchmentDemand||observation?.addition)&&(owner!==simulationWorker||ordinaryResetComplete)?undefined:observation;
            if(retained&&!edit&&pendingRetainedFare?.revision===e.data.revision&&
                pendingRetainedFare.stationId===retained.stationId&&pendingRetainedFare.addition===retained.addition){
                estimateFare=retained.comparison;
                pendingRetainedFare=undefined;
            }
            if(retained?.catchmentDemand&&!NYC_MODE&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE&&
                pendingRetainedCatchment?.revision===e.data.revision&&pendingRetainedCatchment.stationId===retained.stationId&&
                pendingRetainedCatchment.addition===retained.addition&&
                catchmentDemand.source===retained.catchmentDemand.source){
                pendingRetainedCatchment=undefined;
                applyCatchmentObservation(retained.catchmentDemand,e.data.revision);
                renderFirstService();
            }
            if(edit&&edit.revision===e.data.revision){
                const ack=edit.kind==='fleet'?e.data.fleetAck:e.data.scheduleAck;
                if(ack&&ack.id===edit.id&&ack.request===edit.request&&
                    (edit.kind==='fleet'?ack.count===edit.count:ack.interval===edit.interval))pendingFareReset=undefined;
            }
            if(e.data.importedLineRidership&&pendingImportedLineRidership===e.data.revision){
                lineRidership=e.data.importedLineRidership;
                pendingImportedLineRidership=undefined;
            }
            serviceCounts = payload;
            trainsCountDisplay.textContent = String(Object.values(serviceCounts).reduce((n,s) => n+s.active,0));
            if (leftPanelMode === 'route-details') renderRouteDetailsPanel();
        } else if (type === 'TICK') {
            if (payload.revision !== simulationRevision) return;
            if(RUSH_MODE&&rushResetErased)return;
            const { trains: trainData, simTime, stationQueues, totalRidership, budget, cashflowPerHour, avgWaitTime, dailyStationRidership, dailyLineRidership } = payload;
            transfersDelivered=payload.transfersDelivered??0;
            fareReceipts=payload.fareReceipts??0;
            servicePayments=payload.servicePayments??0;
            if(payload.nycDemand)nycConnectedChoices=payload.nycDemand.mappedAlternatives===true;
            if(payload.sandboxModes)sandboxModes=payload.sandboxModes;
            if(payload.catchmentDemand){
                pendingRetainedCatchment=undefined;
                applyCatchmentObservation(payload.catchmentDemand,payload.revision);
            }
            if(NYC_MODE&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE){
                const current=payload.nycDemand,limit=current?.maxSampleAccessStops;
                nycFirstServiceAccess=nycDemandState==='ready'&&current?.state==='ready'&&nycFirstServiceJobs!==undefined&&nycFirstServiceJobs===current.jobs&&(limit===0||limit===1)
                    ?{revision:payload.revision,maxStops:limit}:undefined;
            }
            // Earlier same-revision ticks can still be queued when service is paused.
            if(payload.fareComparison&&!pendingFareReset){
                pendingRetainedFare=undefined;
                estimateFare=payload.fareComparison;
            }
            const transferText=document.querySelector('[data-transfers-delivered]');
            const fareText=document.querySelector('[data-fare-receipts]');
            if(transferText)transferText.textContent=formatNumber(transfersDelivered);
            if(fareText)fareText.textContent=formatLedger(fareReceipts);
            operatingSpend=payload.operatingSpend??0;
            stationOverhead=payload.stationOverhead??0;
            lineAccounts=payload.lineAccounts??{};
            const supportText=document.querySelector('[data-service-payments]');
            if(supportText)supportText.textContent=formatLedger(servicePayments);
            const runningText=document.querySelector('[data-running-cost]');
            const netText=document.querySelector('[data-operating-net]');
            if(runningText)runningText.textContent=formatLedger(operatingSpend);
            if(netText)netText.textContent=formatLedger(fareReceipts+servicePayments-operatingSpend,true);
            const newGrant=!RUSH_MODE&&fundingEarned(normalizeFunding(payload.funding))>fundingEarned(normalizeFunding(simulationProgress.funding));
            const previousTickBudget=simulationProgress.budget;
            simulationProgress = normalizeProgress({ simTime, budget, funding:payload.funding, fareCents:payload.fareCents,careerClock:payload.careerClock });
            updateProgressDisplay(previousTickBudget);
            updateJourneyAge();
            if(ARL_MODE&&payload.arl){
                if(payload.arl.done&&!arlState.done)rememberEndedArlTimetable(owner,payload.revision,payload.simTime,payload.services);
                const compactFinish=payload.arl.done&&matchMedia('(max-width:700px)').matches;
                // The worker can finish before a player's last Pause reaches the UI.
                const latePause=compactFinish&&!arlState.done&&!isPlaying&&arlHudPauseHandoff&&document.activeElement===playBtn;
                const handoff=compactFinish&&(latePause||isPlaying&&document.activeElement===pauseBtn);
                const from=latePause?playBtn:pauseBtn;
                arlState=payload.arl;renderArl();
                if(arlState.done)arlHudPauseHandoff=false;
                if(arlState.done&&(isPlaying||latePause)){
                    if(isPlaying)setPlaying(false);
                    setLeftPanelMode('construction');
                    if(handoff&&(latePause?playBtn.disabled:pauseBtn.style.display==='none')){
                        const active=document.activeElement,replay=arlCard?.querySelector<HTMLButtonElement>('[data-arl-run]');
                        if(replay&&(active===from||active===document.body||active===null)&&
                            visibleLayerControl(replay)&&getComputedStyle(replay).visibility==='visible')replay.focus({preventScroll:true});
                    }
                }
            }
            if(RUSH_MODE&&payload.rush){
                const finished=rushResultArrived(rushStarted,rushState,payload.rush);
                rushState=payload.rush;
                if(finished){
                    // Building for the next attempt changes live cash, not this result.
                    rushClosingBudget=simTime===RUSH_END&&Number.isFinite(payload.budget)?payload.budget:null;
                    const waiting=rushFinalPlatformWaiting(rushState,simTime,totalRidership,stationQueues,stations.features);
                    rushFinalWaiting=waiting===null?null:{rail:rushState.rail,arrived:rushState.arrived,count:waiting};
                    if(rushPlan){
                        const service=payload.services?.[String(rushPlan.lineId)],dispatch=service?.dispatchReliability;
                        const report=rushObservedOperations(rushPlan.interval,service?.missed,payload.fareReceipts,payload.operatingSpend);
                        // An unserved line also reports zero missed slots. Require the tracked line’s closed tally.
                        const closed=dispatch?.pending===0&&dispatch.late===0&&dispatch.lateSeconds===0&&
                            dispatch.onTime===report.served&&dispatch.canceled===report.missed;
                        rushOperations=closed?report:{...report,missed:null,served:null};
                    }
                    recordRushResult(rushState);
                    if(isPlaying)setPlaying(false);
                    setLeftPanelMode('construction');
                    // Announce the end at a stable heading rather than announcing every incoming tick.
                    rushCard?.querySelector<HTMLElement>('[data-rush-title]')?.focus();
                }
                renderRush();
            }
            if (newGrant || (Math.floor(simTime / 60) !== savedMinute && Date.now() - lastProgressSave >= 1000)) {
                storeLayout();
            }

            // A current physical observation supersedes an unpainted rebuild.
            takeExpressMarkerReset(owner,payload.revision,'tick');
            trains.features = trainData.features;
            // Keep the latest positions for Show without scheduling invisible Canvas paints.
            if(!(map instanceof SchematicMap)||map.getLayer('trains-layer')?.layout?.visibility!=='none')
                updateDataSource('trains',trainData);
            trainsCountDisplay.textContent = String(trainData.features.length);
            ridershipDisplay.textContent = `${formatNumber(totalRidership)}`;
            completedSessionTrips = totalRidership;
            renderFirstService();
            cashflowDisplay.textContent = formatCashflow(cashflowPerHour,!CAREER_MODE&&(RUSH_MODE||ARL_MODE));
            waitTimeDisplay.textContent = formatTime(avgWaitTime);

            stationRidership = dailyStationRidership;
            pendingImportedLineRidership=undefined;
            lineRidership = dailyLineRidership;
            serviceScheduleFeedback.observe(payload.revision,simulationRevision);
            serviceCounts = payload.services ?? {};
            confirmedServiceRevision=payload.revision;
            
            replaceStationQueueObservation({revision:payload.revision,counts:stationQueues});
            if(panelOpen&&leftPanelMode==='station-details')renderStationDetails();
            if(leftPanelMode==='route-details'){
                const scene=map,observation=inspectorTelemetry,lineId=selectedLineId;
                const source=canPairServiceRender()?scene?.getSource('lines'):undefined;
                const scope:ServiceRenderScope|undefined=source&&observation?.revision===payload.revision&&lineId!==null&&
                    observation?.line?.id===lineId?{lineId,revision:payload.revision,observation,context:stationService,
                        scene,source,panel:routeDetailsPanel}:undefined;
                const before=scope?servicePanelRender:-1,target=renderRouteDetailsPanel();
                if(scope&&target?.isConnected&&servicePanelRender===before+1&&sameServiceRenderScope(scope))
                    pairedServiceTick={at:simTime,render:servicePanelRender,target,scope};
            }
        } else if (type === 'INCIDENT_EVENT') {
            handleIncidentEvent(payload);
        } else if(type==='PLACEMAP_UNAVAILABLE'){
            if(!ownsBangkokDemandPacket(e.data.retryRequest))return;
            const retry=e.data.retryRequest!==undefined;
            if(retry)bangkokDemandRetry=undefined;
            if(!NYC_MODE&&!retry)constructionSurvey.fail();
            syncBangkokDemandSource('unavailable',retry);
        } else if(type==='PLACEMAP_DATA'){
            if(!ownsBangkokDemandPacket(e.data.retryRequest))return;
            if(e.data.retryRequest!==undefined)bangkokDemandRetry=undefined;
            initConstructionSurvey(payload.footprints,payload.bbox);
            mappedBuildings={type:'FeatureCollection',features:payload.footprints.map((ring:number[][])=>
                ({type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[ring]}}))};
            updateDataSource('mapped-buildings',mappedBuildings);
            syncBangkokDemandSource('ready');
        } else if (type === 'DEMAND_GRID_DATA') {
            if(e.data.retryRequest!==undefined&&!ownsBangkokDemandPacket(e.data.retryRequest))return;
            updateDataSource('demand-grid', payload);
        } else if (type === 'JOURNEY_PLAN_RESULT') {
            if(payload.request<0){receiveCohortPath(type,payload);return;}
            const outcome=planReply(payload,{request:journeyRequest,dispatchRevision});
            if(outcome==='ignore')return;
            tripChecking=false;
            const viewing=leftPanelMode==='journey-planner';
            if(outcome==='refresh'){
                journeyResult=null;tripNeedsRefresh=true;
                if(viewing&&panelOpen&&tripAutoRetry){tripAutoRetry=false;planJourney(true,true);}
                if(viewing)renderJourneyRailReply();
                return;
            }
            tripNeedsRefresh=false;journeyResult=payload;
            if(viewing){
                renderJourneyRailReply();
                if(payload.route)showJourneyOnMap(payload.route,payload.walkAccess??[]);
            }
        } else if(type==='FULL_WALK_RESULT'){
            if(payload.request<0){receiveCohortPath(type,payload);return;}
            if(!fullWalkPending||payload.request!==walkRequest||groundPair!==groundComparisonPair())return;
            const wasPending=fullWalkPending,retrying=fullWalk===null;
            fullWalk=payload.walk;fullWalkPending=false;walkRequest=undefined;
            renderJourneyGraphReply('walk',retrying,wasPending);
        } else if(type==='DRIVE_PLAN_RESULT'){
            if(payload.request<0){receiveCohortPath(type,payload);return;}
            if(!drivePending||payload.request!==roadRequest||groundPair!==groundComparisonPair())return;
            const wasPending=drivePending,retrying=driveResult===null;
            driveResult=payload.road;drivePending=false;roadRequest=undefined;
            renderJourneyGraphReply('drive',retrying,wasPending);
        } else if(type==='NYC_COHORT_RESULT'){
            receiveNycCohort(payload);
        } else if (type === 'DEMAND_DETAILS_RESULT') {
            receiveBangkokDemandDetails(owner,payload);
        }
    };
}

function offerEditionMigration() {
    const card = document.createElement('details');
    card.className = 'edition-migration';
    card.innerHTML = '<summary>Continue an earlier network</summary><p></p><button type="button">Use earlier network</button>';
    const info = card.querySelector('p')!;
    const button = card.querySelector('button')!;
    try {
        if (localStorage.getItem(MIGRATION_KEY) === 'yes') return;
        const legacyBytes=localStorage.getItem(SECOND_EDITION_KEY);
        const prior=readSecondEdition({getItem:()=>legacyBytes});
        if (!prior || (!prior.layout.stations.length && !prior.layout.lines.length && !prior.progress.simTime)) return;
        const current = loadDraft(localStorage);
        const summary=`${prior.layout.stations.length} stations · ${prior.layout.lines.length} tracks · ${formatCurrency(prior.progress.budget)}. The earlier save will stay intact.`;
        const replacement=' This replaces your current Bangkok Sandbox save. A new recovery copy is made only if none exists when you switch. An existing copy will be kept instead. Export layout keeps tracks and stations, not balance or clock.';
        info.textContent=summary+(current?replacement:'');
        const recoveryKey='bangkok-transit.pre-consolidation.v1';
        const topology=(raw:string|null)=>{
            const layout=loadDraft({getItem:()=>raw})?.layout;
            return JSON.stringify([
                layout?.stations.map(s=>[s.id,s.geometry.coordinates])??[],
                layout?.lines.map(l=>[l.id,l.geometry.coordinates,l.properties.sharedWith,l.properties.elevation,
                    l.properties.trackCount,l.properties.buildMethod,l.properties.speedZones])??[],
            ]);
        };
        const changedTopology={};
        let confirmation:{revision:number;raw:string|null}|undefined;
        let committed=false;
        button.onclick = () => {
            if(committed)return;
            try {
                const revision=draftWriteGuard?.revisionStatus();
                if(revision==='conflict')throw new Error('Another tab updated your network. No switch was made.');
                if(revision!=='current')throw new Error('The current save could not be checked. No switch was made.');
                const existing=localStorage.getItem(DRAFT_KEY);
                const hasLocalWork=lines.features.length||stations.features.length||drawingLinePoints.length||
                    cityHasUnfinishedTrack()||isPlaying||simulationProgress.simTime>INITIAL_PROGRESS.simTime||
                    simulationProgress.budget!==INITIAL_PROGRESS.budget;
                if(!confirmation&&(existing||hasLocalWork)){
                    confirmation={revision:simulationRevision,raw:existing};
                    button.textContent='Confirm switch';
                    if(existing)info.textContent=summary+replacement;
                    else info.textContent='This tab has unsaved work. Export layout first to keep built tracks and stations. Balance, time, and unfinished drawings are not included.';
                    return;
                }
                const switched=draftWriteGuard?.save(()=>{
                    // This runs only after the first exact check. Save recovery bytes before any overwrite.
                    if(localStorage.getItem(DRAFT_KEY)!==existing)throw new Error('Another tab updated your network. No switch was made.');
                    if(localStorage.getItem(SECOND_EDITION_KEY)!==legacyBytes)throw new Error('The earlier network changed. No switch was made.');
                    const backup=existing?localStorage.getItem(recoveryKey):null;
                    // Ordinary progress checkpoints can advance without a new layout.
                    // Ask again only if this revision saved new infrastructure an older archive won't preserve.
                    if(existing&&backup&&confirmation&&confirmation.raw!==existing&&confirmation.revision!==simulationRevision){
                        const currentTopology=topology(existing);
                        let backupTopology:string|undefined;
                        try{backupTopology=topology(backup);}catch{/* An unreadable archive cannot confirm what it preserves. */}
                        if(currentTopology!==topology(confirmation.raw)&&currentTopology!==backupTopology){
                            confirmation={revision:simulationRevision,raw:existing};
                            throw changedTopology;
                        }
                    }
                    if(existing&&!backup)localStorage.setItem(recoveryKey,existing);
                    return prior.layout;
                },prior.progress);
                if(switched?.kind==='conflict')throw new Error('Another tab updated your network. No switch was made.');
                if(switched?.kind!=='saved')throw new Error('The current save could not be checked. No switch was made.');
                // The next page must adopt the migrated layout. The still-open old one must not autosave over it.
                suppressSave=true;
                committed=true;
                button.setAttribute('aria-disabled','true');
                button.textContent='Earlier network saved';
                info.textContent='Earlier layout saved. Reload the page to open the current save; this tab cannot autosave the old layout.';
                try{localStorage.setItem(MIGRATION_KEY,'yes');}catch{/* Network already migrated. */}
                try{window.location.reload();}catch{/* Keep the completed receipt while this page remains open. */}
            }catch(error){
                info.textContent=error===changedTopology
                    ? summary+replacement+' The saved layout changed. Review it before confirming again.'
                    : error instanceof Error?error.message:'Could not switch networks.';
            }
        };
        card.open = new URLSearchParams(location.search).has('continue');
    } catch {
        if (!new URLSearchParams(location.search).has('continue')) return;
        info.textContent = 'Could not read the earlier network in this browser. Its original data is unchanged.';
        button.hidden = true;
        card.open = true;
    }
    draftStatus.before(card);
}

function addProgressReset(){
    if(RUSH_MODE)return;
    const row=document.createElement('div');
    row.className='sandbox-save-actions';
    const open=document.createElement('button');
    open.type='button';open.textContent='Reset all game progress';
    row.append(open);draftStatus.after(row);
    const dialog=document.createElement('dialog');
    dialog.className='sandbox-save-dialog';
    dialog.setAttribute('aria-labelledby','sandbox-reset-title');
    dialog.innerHTML=`<h2 id="sandbox-reset-title">Start a new game?</h2>
        <p>Erase Sandbox, Career and historical replay saves, Rush Hour scores and older saves in this browser. No backup will be kept.</p>
        <p data-reset-error role="alert" hidden></p>
        <div class="sandbox-dialog-actions"><button type="button" data-reset-cancel>Cancel</button>
        <button type="button" data-reset-confirm>Erase and start fresh</button></div>`;
    document.body.append(dialog);
    const confirm=dialog.querySelector<HTMLButtonElement>('[data-reset-confirm]')!;
    const cancel=dialog.querySelector<HTMLButtonElement>('[data-reset-cancel]')!;
    const errorBox=dialog.querySelector<HTMLElement>('[data-reset-error]')!;
    let erased=false;
    let recovery:HTMLElement|undefined,reload:HTMLButtonElement|undefined,mapSurface:HTMLElement|null=null;
    let confirmed:ReturnType<typeof captureGameReset>|undefined;
    function requireNewConfirmation(message:string){
        confirmed=undefined;
        const ownedFocus=document.activeElement===confirm;
        confirm.disabled=true;
        errorBox.textContent=message;
        errorBox.hidden=false;
        if(ownedFocus)cancel.focus();
    }
    function ask(){
        if(!erased){
            try{
                // The active writer already checks its own bytes and can keep autosaving while the dialog is open.
                confirmed=captureGameReset(localStorage,!!draftWriteGuard);
                confirm.disabled=false;
                errorBox.hidden=true;
            }catch{
                requireNewConfirmation('Could not check all saves. Close and reopen Reset to try again.');
            }
        }
        dialog.showModal();cancel.focus();
    }
    open.onclick=ask;
    cancel.onclick=()=>{confirmed=undefined;dialog.close();};
    dialog.onclose=()=>{
        if(dialog.open)return;
        confirmed=undefined;
        if(!recovery||!reload)return;
        recovery.hidden=false;
        const active=document.activeElement;
        if(!active||active===document.body||dialog.contains(active)||uiContainer.contains(active)||mapSurface?.contains(active))
            reload.focus({preventScroll:true});
    };
    confirm.onclick=()=>{
        if(erased||!confirmed||!dialog.open)return;
        if(CAREER_MODE&&pendingCareerTrack){
            errorBox.textContent=CAREER_TRACK_PENDING;
            errorBox.hidden=false;
            return;
        }
        const activeStatus=draftWriteGuard?.revisionStatus();
        if(activeStatus==='conflict'){
            errorBox.textContent='Another tab changed this save. Reload before resetting.';
            errorBox.hidden=false;
            return;
        }
        if(activeStatus==='unavailable'){
            requireNewConfirmation('Could not check this save. Close and reopen Reset to try again.');
            return;
        }
        // Do not let the old tab's pause/pagehide callbacks save wiped progress again.
        suppressSave=true;
        try{
            resetGameProgress(localStorage,undefined,confirmed);
        }catch(error){
            suppressSave=false;
            if(error instanceof ResetConfirmationChanged){
                requireNewConfirmation('Another tab changed a save. Close and reopen Reset to confirm again.');
                return;
            }
            errorBox.textContent=error instanceof AggregateError
                ?'Reset stopped before all original saves could be restored. Check your saves before trying again.'
                :'Game progress could not be fully erased in this browser.';
            errorBox.hidden=false;
            return;
        }
        const ownedFocus=document.activeElement===confirm;
        erased=true;
        ordinaryResetComplete=true;
        pendingDemandTap=null;
        confirmed=undefined;
        // Both renderers use a separate map host. Keep the confirmation and its
        // nonmodal recovery outside the two obsolete, now inert app surfaces.
        uiContainer.inert=true;
        mapSurface=document.getElementById('map');
        if(mapSurface)mapSurface.inert=true;
        recovery=document.createElement('section');
        recovery.id='ordinary-reset-recovery';recovery.hidden=true;
        recovery.setAttribute('aria-labelledby','ordinary-reset-recovery-title');
        const content=document.createElement('div');
        const title=document.createElement('h2');title.id='ordinary-reset-recovery-title';title.textContent='Game progress was erased.';
        const instruction=document.createElement('p');instruction.setAttribute('role','status');instruction.textContent='Reload the page to start fresh.';
        reload=document.createElement('button');reload.type='button';reload.textContent='Reload Metro Atlas';
        reload.onclick=()=>{
            try{location.reload();}catch{instruction.textContent='Reload was blocked. Reload this tab using your browser.';}
        };
        content.append(title,instruction,reload);recovery.append(content);document.body.append(recovery);
        confirm.disabled=true;
        cancel.textContent='Close';
        errorBox.textContent='Game progress was erased. Reload the page to start fresh.';
        errorBox.hidden=false;
        if(ownedFocus)cancel.focus();
        if(isPlaying)setPlaying(false);
        try{location.reload();}catch{/* Keep the receipt and prevent old writes even if reload is blocked. */}
    };
    const url=new URL(location.href);
    if(url.searchParams.get('reset')==='all'){
        url.searchParams.delete('reset');
        history.replaceState(history.state,'',url);
        ask();
    }
}

async function main() {
    renderUI();
    initSimulationWorker();
    let pristineOpening:string|undefined;
    try {
        const candidateGuard=createDraftWriteGuard(localStorage);
        const draft=candidateGuard.load();
        if (draft) {
            lastSavedTimestamp = draft.savedAt;
            simulationProgress = draft.progress;
            if(RUSH_MODE)rushCapitalBudget=draft.progress.budget;
            savedMinute = Math.floor(simulationProgress.simTime / 60);
            updateProgressDisplay();
            simulationWorker.postMessage({ type: 'RESTORE_PROGRESS', payload: simulationProgress });
            loadScenario(draft.layout, true);
        }else if(!RUSH_MODE&&!ARL_MODE&&(NYC_MODE||(CAREER_MODE&&ACTIVE_CITY==='bangkok'))){
            pristineOpening=JSON.stringify(normalizeProgress(simulationProgress));
        }
        // Only the layout actually adopted by the UI becomes writable.
        draftWriteGuard=candidateGuard;
    } catch (error) {
        const blocked = error !== null && typeof error === 'object' && 'name' in error && error.name === 'SecurityError';
        const recovery = blocked
            ? 'Browser storage is blocked. This tab won’t save.'
            : 'Local progress could not be read. The saved data was not replaced. This tab won’t save.';
        const message = recovery + ' Keep this tab open. Export layout keeps tracks and stations, not balance or time.';
        draftStatus.textContent = message;
        showBanner(message, 'metro-save-startup', 'error-banner', 0);
    }
    if(RUSH_MODE){
        if(lines.features.length||stations.features.length)prepareRush(true);
        else prepareRush();
    }else if(ARL_MODE){prepareArl();setLeftPanelMode('construction');}
    else {if(!CAREER_MODE&&!NYC_MODE)offerEditionMigration();else if(CAREER_MODE){updateProgressDisplay();const importer=document.getElementById('import-btn') as HTMLButtonElement|null;if(importer){importer.disabled=true;importer.title='Free layout imports are disabled in Career.';}}addProgressReset();}
    if(NYC_MODE&&CAREER_MODE&&!lines.features.length)setLeftPanelMode('construction');
    window.addEventListener('pagehide', () => {
        // The opening clock alone is not work. Do not reserve a blank slot for a tab that never played or saved.
        if(pristineOpening!==undefined&&lastSavedTimestamp===0&&lastProgressSave===0&&simulationRevision===0&&
            !lines.features.length&&!stations.features.length&&JSON.stringify(normalizeProgress(simulationProgress))===pristineOpening)return;
        // Bangkok Sandbox can commit paid work before its first tick, even when the first save failed.
        const workedBangkokOpening=!NYC_MODE&&!CAREER_MODE&&!RUSH_MODE&&!ARL_MODE&&draftWriteGuard&&simulationRevision>0&&
            (lines.features.length>0||stations.features.length>0||simulationProgress.budget!==INITIAL_PROGRESS.budget);
        if (lastSavedTimestamp > 0 || simulationProgress.simTime > 0 || workedBangkokOpening) storeLayout();
    });
    // An explicit Simple link chooses the starting renderer, not later Settings or Layers actions.
    if(new URLSearchParams(location.search).get('map')==='simple')startSchematic();
    else await initMap();
}

main();
