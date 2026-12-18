import {createRailTransferBound} from './rail-transfer-bound';
import {indexTrackStops,nextTrackStopIndex,sampleTrackChainage,walkTrackChainage} from './rail-stop-index';
import {nycInterchanges,nycInterchangeServedIds,NYC_PLATFORM,samePlatformPoint} from './nyc-interchanges';
import {curveSpeed,makeSpeedSpans,normalizeSpeedZones,type SpeedSpan} from './rail-speed-zones';
import {InspectorTelemetry,estimateDepartures,type AutoDepartureSpace,type HeldDeparture,type InspectorWatch,type InspectorSnapshot} from './inspector-telemetry';
import {nycGroundCosts,type GroundNetworkPack} from './nyc-ground-mode';
import {buildNycDemand,nycTripIntake,inspectNycCohort,type NycJobPack} from './nyc-demand';
import {indexNycSampleEndpoints,nycSampleAccessUpperBound,NYC_FIRST_SERVICE_MAX_LAYOUT} from './nyc-first-service-access';
import {forecastRuns,indexTimetable,chooseTimetableJourney,hasForecastBoarding,forecastCallComponents} from './timetable-profile';
import {DriveGraph,type DrivePack} from './drive-routing';
import {makeArlReplay,emptyArlScore,ARL_START,ARL_DRAIN_END,ARL_CAPACITY} from './arl-cohort';
import arlSource from './assets/arl-2018-02-01-0700.json' with {type:'json'};
import {prepareBuildingCatchments, sampleBuildingTrip, type PlacePack} from './real-places';
import { buildStationCatchments, sampleCatchmentTrip, LOCAL_TRIP_SHARE, type CatchmentStop } from './station-catchments';
import { SANDBOX_SERVICE_PAYMENT, emptyLineAccount, ticketShares, type LineAccount } from './line-accounts';
import { FARE_PLANS, DEFAULT_FARE_CENTS, fareCents, emptyFareComparison } from './fare-policy';
import {WalkGraph,decodeWalkBytes,type WalkJourney} from './walk-routing';
import { districtAt, sandboxPopulationGrid } from './bangkok-population';
import { playbackSpeed, playbackInterval, SIMULATION_STEP_SECONDS as TICK_SECONDS, type PlaybackSpeed } from './simulation-clock';
import {CAREER_RULES,careerFareCents,postCareerCash,openCareerClock,restoreCareerClock,settleCareer,type CareerClock} from './career-finance';
import { normalizeFunding, fundArrival } from './city-funding';
import {STATION_BUILD_COST,STATION_BUILD_COST_CENTS,type CareerStopReceipt,type CareerTrackReceipt} from './career-stop-command';
import {DISTRICT_LINKS,sandboxMode,type ModeCounts} from './sandbox-demand';
import {chooseMode,emptyRush,rushPass,RUSH_COHORT,RUSH_DEMAND_END,RUSH_END,RUSH_START,tripFor} from './rush-hour';
import { RUNNING_BUFFER_M,runningAuthorities,protectedSpeed,type RunningTrain } from './running-signals';
import { SharedTerminalDispatcher,CONSIST_METERS } from './terminal-signals';
import { servedStops } from './shared-service';
import { findFastestJourney, findClockJourney, findAccessibleJourney, MAX_ACCESS_METERS, WALK_SPEED_MPS, MAX_TRANSFERS, type TransfersFrom, type AccessStop, type ServiceLine, type Itinerary } from './transit-routing';
import { DispatchReliability, type DispatchReliabilityStats, departureInterval, scheduledSlot, fleetSize, TRAIN_CREW_PER_HOUR, SERVICE_SPEED, SERVICE_DWELL } from './service-fleet';
// FIX: Wrap the entire worker in an IIFE to prevent global scope pollution and identifier conflicts.
(() => {

// --- TYPE DEFINITIONS ---
type Point = { type: 'Point', coordinates: number[] };
type LineString = { type: 'LineString', coordinates: number[][] };
type Feature<T> = { type: 'Feature', geometry: T, properties: any, id?: number | string };
type FeatureCollection<T> = { type: 'FeatureCollection', features: Feature<T>[] };

interface SimStation {
    id: number | string;
    coords: number[];
    name: string;
    lines: Set<number|string>;
}

interface SimLine {
    id: number | string;
    coords: number[][];
    chainage: readonly number[];
    length: number;
    runningLimited?:number;
    speedSpans:SpeedSpan[];
    sharedWith?:number|string;
    targetFleet: number;
    interval:number;
    service:LineService;
    stationDistances: { id: number | string; distance: number; index: number }[];
}

type Departure = {at:number;stationId:number|string;direction:1|-1;boarded:number;scheduledAt?:number;scheduleDelaySeconds?:number};
type LineService = {slot:[number,number];last:[number,number];spacingSum:number;spacingSamples:number;
    waitSum:number;waitSamples:number;missed:number;recent:Departure[];dispatch:DispatchReliability};
const newService=():LineService=>({slot:[-1,-1],last:[-1,-1],spacingSum:0,spacingSamples:0,
    waitSum:0,waitSamples:0,missed:0,recent:[],dispatch:new DispatchReliability()});

interface Passenger {
    id: number;
    originStationId: number | string;
    destinationStationId: number | string;
    route: Route | null;
    currentLegIndex: number;
    spawnTime: number;
    readyAt: number;
    quotedFareCents?:number;
}

interface Train {
    id: number;
    lineId: number | string;
    distanceAlongLine: number;
    speed: number; // m/s
    direction: 1 | -1;
    state: 'moving' | 'dwelling';
    dwellTimeRemaining: number;
    currentStationIndex: number;
    passengers: Passenger[];
    capacity: number;
    retiring: boolean;
    retired?: boolean;
    // A timed/shared terminal visit has not boarded at arrival. Keep that
    // obligation if the player switches to an independent Auto service.
    terminalBoardingDeferred?:boolean;
    visitBoarded?:number;
    visitDenied?:number;
}

type Route = Itinerary;
interface Incident {
    id: number;
    type: 'speed_cap' | 'extra_dwell';
    message: string;
    targetId: number | string; // trainId or stationId
    expiresAt: number; // simTime when it ends
    value: number; // e.g. speed cap value or extra dwell seconds
}

// --- SIMULATION DATA ---
let DEMAND_GRID: FeatureCollection<Point> | null = null;
const HOURLY_MULTIPLIERS = [0.1, 0.1, 0.1, 0.1, 0.2, 0.5, 0.8, 1.2, 1.5, 1.2, 0.8, 0.7, 0.7, 0.6, 0.8, 1.0, 1.4, 1.6, 1.3, 0.9, 0.6, 0.4, 0.2, 0.1];
let TOTAL_DEMAND = 0;
const demandCumulative: number[] = [];


let nycEnabled=false;
let nycDemand:ReturnType<typeof buildNycDemand>|undefined;
let nycLoad:Promise<void>|undefined;
let nycDemandState:'loading'|'ready'|'unavailable'='loading';
let nycGround:ReturnType<typeof nycGroundCosts>|undefined;
const NY_ALTERNATIVES=new URL('./assets/cities/NYC/nyc-ground-alternatives.json.gz',import.meta.url);
const NY_DEMAND_URL=new URL('./assets/cities/NYC/nyc-corridor-job-pairs-2024.json.gz',import.meta.url);
const NY_EXTENDED_ALTERNATIVES=new URL('./assets/cities/NYC/nyc-l-6-ground-alternatives.json.gz',import.meta.url);
const NY_EXTENDED_DEMAND=new URL('./assets/cities/NYC/nyc-l-6-job-pairs-2024.json.gz',import.meta.url);
type NycDataset={demand:ReturnType<typeof buildNycDemand>;ground?:ReturnType<typeof nycGroundCosts>;
    sampleGrid?:ReturnType<typeof indexNycSampleEndpoints>};
type NycSampleTopology={revision:number;served:readonly SimStation[]};
let nycSampleTopology:NycSampleTopology|undefined;
let activeNycSample:NycDataset|undefined;
let nycSampleAccess:{dataset:NycDataset;topology:NycSampleTopology;max:0|1|undefined}|undefined;
function refreshNycSampleAccess(){
    if(!nycEnabled||careerClock||rushEnabled||arlEnabled||!activeNycSample||!nycSampleTopology||
        nycSampleTopology.revision!==revision){
        nycSampleAccess=undefined;return;
    }
    if(nycSampleAccess?.dataset===activeNycSample&&nycSampleAccess.topology===nycSampleTopology)return;
    const max=nycSampleAccessUpperBound(activeNycSample.sampleGrid,nycSampleTopology.served,turfDistance,MAX_ACCESS_METERS);
    nycSampleAccess={dataset:activeNycSample,topology:nycSampleTopology,max};
}
function createNycDataset(jobs:NycJobPack,ground?:ReturnType<typeof nycGroundCosts>):NycDataset{
    const demand=buildNycDemand(jobs);
    return {demand,ground,sampleGrid:indexNycSampleEndpoints(demand.sampleEndpoints)};
}
let nycBase:NycDataset|undefined,nycExtended:NycDataset|undefined;
let nycBaseFailed=false;
let nycExpansionWanted=false,nycExtendedLoad:Promise<void>|undefined;

async function readNycPack<T>(url:URL):Promise<T>{
    const r=await self.fetch(url);
    if(!r.ok)throw Error('Missing NYC data asset');
    const b=new Uint8Array(await r.arrayBuffer());
    return (b[0]===31&&b[1]===139
        ?await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
        :JSON.parse(new TextDecoder().decode(b))) as T;
}
// Career construction joins balance and layout before exposing any observation
// produced by its synchronous topology rebuild. Normal publishers still post immediately.
let careerBuildObservations:unknown[]|undefined;
function publishNetworkObservation(packet:unknown){
    if(careerBuildObservations)careerBuildObservations.push(packet);
    else self.postMessage(packet);
}
function applyNycDataset(){
    const active=nycExpansionWanted&&nycExtended?nycExtended:nycBase;
    if(!active){
        activeNycSample=undefined;nycSampleAccess=undefined;
        if(nycDemand){
            // A cached expansion is not the active city sample without the published interchange.
            nycDemand=undefined;nycGround=undefined;nycAccessCache.clear();DEMAND_GRID=null;
            publishNetworkObservation({type:'DEMAND_GRID_DATA',payload:{type:'FeatureCollection',features:[]}});
        }
        const state=nycBaseFailed&&!(nycExpansionWanted&&nycExtendedLoad)?'unavailable':'loading';
        if(state!==nycDemandState){
            nycDemandState=state;
            publishNetworkObservation({type:'NYC_DATA_STATE',payload:{state}});
        }
        return;
    }
    if(active.demand===nycDemand)return;
    nycDemand=active.demand;nycGround=active.ground;nycDemandState='ready';
    activeNycSample=active;refreshNycSampleAccess();
    nycAccessCache.clear();
    DEMAND_GRID={type:'FeatureCollection',features:nycDemand.homes.map(([x,y,jobs])=>({
        type:'Feature',geometry:{type:'Point',coordinates:[x,y]},properties:{demand:jobs}
    }))};
    publishNetworkObservation({type:'DEMAND_GRID_DATA',payload:DEMAND_GRID});
    publishNetworkObservation({type:'NYC_DATA_STATE',payload:{state:'ready',jobs:nycDemand.total,extended:active===nycExtended}});
}
function loadNycData(){
    return nycLoad??=Promise.all([readNycPack<NycJobPack>(NY_DEMAND_URL),
        readNycPack<GroundNetworkPack>(NY_ALTERNATIVES).catch(()=>undefined)]).then(([jobs,ground])=>{
        nycBase=createNycDataset(jobs,ground&&ground.meta.points===jobs.tracts.length?nycGroundCosts(ground):undefined);
        applyNycDataset();
    }).catch(()=>{
        nycBaseFailed=true;
        applyNycDataset();
    });
}
function loadNycExtension(){
    return nycExtendedLoad??=Promise.all([readNycPack<NycJobPack>(NY_EXTENDED_DEMAND),
        readNycPack<GroundNetworkPack>(NY_EXTENDED_ALTERNATIVES)]).then(([jobs,ground])=>{
        if(jobs.tracts.length!==ground.meta.points)throw Error('NYC expansion reference mismatch');
        nycExtended=createNycDataset(jobs,nycGroundCosts(ground));
        applyNycDataset();
    }).catch(()=>{
        nycExtendedLoad=undefined;
        applyNycDataset();
        if(nycExpansionWanted)self.postMessage({type:'NYC_EXTENDED_UNAVAILABLE'});
    });
}
const DRIVE_URL=new URL('./assets/bangkok-drive.json.gz',import.meta.url);
const NYC_DRIVE_URL=new URL('./assets/cities/NYC/nyc-drive.json.gz',import.meta.url);
let driveLoad:Promise<DriveGraph|null>|undefined;
function loadDrivingData(retry=false):Promise<DriveGraph|null>{
    if(retry&&driveLoad){
        const failed=driveLoad;
        return failed.then(graph=>{
            if(graph)return graph;
            if(driveLoad===failed)driveLoad=undefined;
            // Concurrent retries join the replacement; never cascade on a second failure.
            return loadDrivingData();
        });
    }
    return driveLoad??=self.fetch(nycEnabled?NYC_DRIVE_URL:DRIVE_URL).then(async r=>{
        if(!r.ok)return null;
        const bytes=new Uint8Array(await r.arrayBuffer());
        return new DriveGraph((bytes[0]===31&&bytes[1]===139
            ?await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
            :JSON.parse(new TextDecoder().decode(bytes))) as DrivePack);
    }).catch(()=>null);
}

const PLACES_URL=new URL('./assets/bangkok-real-places.json.gz',import.meta.url);
let places:PlacePack|null=null;
let placesGraph:WalkGraph|null=null;
let placedAccess:ReturnType<typeof prepareBuildingCatchments>=[];
let placesState:'loading'|'ready'|'unavailable'='loading';
let placesLoad:Promise<void>|undefined;
let lastPlacesRetry=0;
let activePlacesRetry:number|undefined;
function loadPlaces(retryRequest?:number){
    const stamp=retryRequest===undefined?{}:{retryRequest};
    return placesLoad??=Promise.all([self.fetch(PLACES_URL).then(async r=>{
        if(!r.ok)throw Error('Mapped buildings missing');
        const bytes=new Uint8Array(await r.arrayBuffer());
        return (bytes[0]===31&&bytes[1]===139?
            await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json():
            JSON.parse(new TextDecoder().decode(bytes))) as PlacePack;
    }),loadWalkingData(retryRequest!==undefined)]).then(([data,graph])=>{
        if(!graph||!data.homes.length||!data.destinations.length)throw Error('Mapped demand needs connected paths');
        places=data;placesGraph=graph;placesState='ready';
        generateMappedDemand();
        refreshBuildingAccess();
        self.postMessage({type:'DEMAND_GRID_DATA',payload:DEMAND_GRID,...stamp});
        self.postMessage({type:'PLACEMAP_DATA',payload:{bbox:data.meta.bbox,footprints:data.footprints??[],roads:data.roads??[]},...stamp});
    }).catch(()=>{placesState='unavailable';self.postMessage({type:'PLACEMAP_UNAVAILABLE',...stamp});})
        .finally(()=>{if(activePlacesRetry===retryRequest)activePlacesRetry=undefined;});
}
function generateMappedDemand(){
    const cohort=places!.homes;
    const sum=cohort.reduce((n,c)=>n+c[2],0);
    TOTAL_DEMAND=0;demandCumulative.length=0;
    DEMAND_GRID={type:'FeatureCollection',features:cohort.map(([x,y,w])=>{
        const demand=Math.max(.1,27629*w/sum);
        TOTAL_DEMAND+=demand;demandCumulative.push(TOTAL_DEMAND);
        return {type:'Feature',geometry:{type:'Point',coordinates:[x,y]},properties:{demand}};
    })};
}
function refreshBuildingAccess(){
    if(!places||!placesGraph||rushEnabled)return;
    const served=Object.values(simStations).filter(station=>[...station.lines].some(id=>simLines[id]?.stationDistances.length>=2));
    placedAccess=prepareBuildingCatchments(places,placesGraph,served.map(station=>({id:station.id,coords:station.coords as [number,number]})));
}
const WALK_URL=new URL('./assets/bangkok-walk.json.gz',import.meta.url);
const NYC_WALK_URL=new URL('./assets/cities/NYC/nyc-walk.pack.gz',import.meta.url);
let walkingData:Promise<WalkGraph|null>|undefined;
function loadWalkingData(retry=false):Promise<WalkGraph|null>{
    if(retry&&walkingData){
        const failed=walkingData;
        return failed.then(graph=>{
            if(graph)return graph;
            if(walkingData===failed)walkingData=undefined;
            // Concurrent retries join the replacement; never cascade on a second failure.
            return loadWalkingData();
        });
    }
    return walkingData??=self.fetch(nycEnabled?NYC_WALK_URL:WALK_URL).then(async response=>{
        if(!response.ok)return null;
        const bytes=new Uint8Array(await response.arrayBuffer());
        const raw=bytes[0]===31&&bytes[1]===139
            ?new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
            :bytes;
        return new WalkGraph(decodeWalkBytes(raw));
    }).catch(()=>null);
}
// --- STATE ---
let simulationInterval: number | null = null;
let pace:PlaybackSpeed=1;
let simTime = 0; // seconds
let revision = 0;
let lastFleetRequest=0;
let lastCareerStopRequest=0,lastCareerTrackRequest=0;
const trains: Train[] = [];
const terminalDispatcher=new SharedTerminalDispatcher();
const MAX_SELECTED_QUEUE_SCAN=16_384;
let observedQueueRevision=-1,observedQueueTime=-1;
const selectedQueueMemo=new Map<SimLine,number|undefined>();
let hasProcessedTick=false;
const initialFormations=new WeakSet<SimLine>();
const inspector=new InspectorTelemetry();
let inspectorWatch:InspectorWatch={};
const simLines: { [id: number | string]: SimLine } = {};
const simStations: { [id: number | string]: SimStation } = {};
let stationTransfers:TransfersFrom=()=>[];
let withinTransferBudget=createRailTransferBound([]);
function setStationTransfers(){
    stationTransfers=()=>[];
    if(!nycEnabled)return;
    const served=nycInterchangeServedIds(Object.values(simLines));
    const graph=nycInterchanges(Object.values(simStations).map(s=>({id:s.id,coords:s.coords,served:served.has(s.id)})));
    stationTransfers=graph.transfers;
    nycExpansionWanted=graph.hasOriginalPair;
    if(nycExpansionWanted&&typeof self.fetch==='function')void loadNycExtension();
    applyNycDataset();
}
const stationQueues: { [stationId: string | number]: Passenger[] } = {};
const allPassengers: { [id: number]: Passenger } = {};

let nextTrainId = 1;
let nextPassengerId = 1;
let nextIncidentId = 1;
let totalRidership = 0;
let transfersDelivered = 0;
let fareReceipts = 0;
let servicePayments = 0;
let sandboxFare=DEFAULT_FARE_CENTS;
let fareComparison=emptyFareComparison();
let operatingSpend = 0;
let stationOverhead=0;
let lineAccounts:Record<string,LineAccount>=Object.create(null);
function account(id:number|string){
    return lineAccounts[id]??=emptyLineAccount();
}

let funding=normalizeFunding(null);
let sandboxModes:ModeCounts={rail:0,car:0,walk:0};
let localCatchments:ReturnType<typeof buildStationCatchments>=[];
let catchmentAttempts=0;
let catchmentRail=0;
let rushEnabled=false;
let arlEnabled=false;
let arlReplay:ReturnType<typeof makeArlReplay>|null=null;
let arlScore=emptyArlScore();
const historicalStationId=(code:string)=>arlSource.stationCodes.indexOf(code)+1;
let rush=emptyRush();
let rushIndex=0;
const journeyCache=new Map<string,Itinerary|null>();
const rushFallbackCache=new Map<string,ReturnType<typeof findAccessibleJourney>>();
const clockServices=new Map<string|number,ServiceLine>();
let clockServicesTime=-1;
let plannerEpoch=0; // Invalidates an in-flight walking-access load after a service/layout/clock edit.
let timedProfile:{base:number;eligible:Set<string|number>;needsNominalFallback:boolean;table:ReturnType<typeof indexTimetable>;cache:Map<string,Itinerary|null>;manualComponents?:ReturnType<typeof forecastCallComponents>}|null=null;
function clearJourneyCache(){plannerEpoch++;timedProfile=null;journeyCache.clear();rushFallbackCache.clear();clockServices.clear();clockServicesTime=-1;}


// Economic State
let budget = 5_000_000_000;
let totalOpex = 0;
let totalRevenue = 0;
let cashflowPerHour = 0;
let careerClock:CareerClock|null=null;

// KPI State
let totalPassengerWaitTime = 0;
let completedTrips = 0;
let dailyStationRidership: { [key: string]: number } = {};
let dailyLineRidership: { [key: string]: number } = {};
let lastDayRollover = 0;
let totalTrainKm = 0;
let lastIncidentKm = 0;

// Incidents
const activeIncidents: { [id: number]: Incident } = {};


// --- CONSTANTS ---


const TRAIN_ACCELERATION = 0.8; // m/s^2
const MAX_TRAIN_SPEED = SERVICE_SPEED; // m/s (80 km/h)
const BASE_DWELL_TIME = SERVICE_DWELL; // seconds
const TRAIN_CAPACITY = 200;
const FARE_PER_KM = 0.15; // $ per passenger-km
const OPEX_PER_TRAIN_KM = 5; // $
const OPEX_PER_STATION_HOUR = 50; // $
const INCIDENT_RATE_PER_10K_KM = 0.5;



// --- HELPERS ---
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

function sendCheckpoint(reason: 'pause' | 'build' | 'restored' | 'fare') {
    self.postMessage({ type: 'CHECKPOINT', payload: { revision, reason, progress: { simTime, budget, careerClock:careerClock??undefined, funding: rushEnabled||arlEnabled||careerClock?undefined:funding, fareCents:rushEnabled||arlEnabled||careerClock?undefined:sandboxFare } } });
}

// --- ON MESSAGE HANDLER ---
self.onmessage = (e) => {
    const { type, payload } = e.data;
    switch (type) {
        case 'WATCH_INSPECTOR':
            inspectorWatch={stationId:payload?.stationId??null,lineId:payload?.lineId??null};
            publishInspector(true);break;
        case 'START':
            // A Run click may reach us before the UI receives the terminal tick.
            if((arlEnabled&&arlScore.done)||(rushEnabled&&rush.done))break;
            if (simulationInterval===null) {
                simulationInterval = self.setInterval(simulationTick, playbackInterval(pace));
            }
            break;
        case 'SET_SPEED': {
            const next=rushEnabled?1:playbackSpeed(payload?.speed);
            if(next===pace)break;
            pace=next;
            if(simulationInterval!==null){
                self.clearInterval(simulationInterval);
                simulationInterval=self.setInterval(simulationTick,playbackInterval(pace));
            }
            break;
        }
        case 'PAUSE':
            if (simulationInterval) {
                self.clearInterval(simulationInterval);
                simulationInterval = null;
            }
            sendCheckpoint('pause');
            break;
        case 'SET_CAREER':
            removalStamp=null;
            if(!careerClock&&!rushEnabled&&!arlEnabled&&simulationInterval===null&&simTime===0&&totalRidership===0){
                simTime=CAREER_RULES.openingTime;careerClock=openCareerClock(simTime);budget=CAREER_RULES.openingDollars;
            }
            break;
        case 'RESTORE_PROGRESS':
            if (simulationInterval) break;
            removalStamp=null;
            observedQueueRevision=-1;selectedQueueMemo.clear();
            if (Number.isFinite(payload?.simTime) && payload.simTime >= 0) {
                if(simTime!==payload.simTime){
                    inspector.reset(payload.simTime);
                    for(const line of Object.values(simLines))line.service.dispatch=new DispatchReliability();
                }
                simTime = payload.simTime;
                clearJourneyCache();
                lastDayRollover = Math.floor(simTime / 86400) * 86400;
            }
            if (Number.isFinite(payload?.budget)) budget = payload.budget;
            if(careerClock)careerClock=restoreCareerClock(payload?.careerClock,simTime);
            funding=normalizeFunding(careerClock?null:payload?.funding);
            sandboxFare=fareCents(payload?.fareCents);
            publishInspector();sendCheckpoint('restored');
            break;
        case 'SET_FARE':
            if(!rushEnabled&&!arlEnabled&&!careerClock){
                sandboxFare=fareCents(payload?.cents);
                sendCheckpoint('fare');
            }
            break;
        case 'BUILD_CAREER_STOP':
            buildCareerStop(payload);break;
        case 'BUILD_CAREER_TRACK':
            buildCareerTrack(payload);break;
        case 'UPDATE_NETWORK': {
            if(preserveAfterUnusedStationRemoval(payload)){
                revision=payload.revision;
                // This guarded removal cannot alter any served stop's identity or coordinates.
                if(nycSampleTopology)nycSampleTopology.revision=revision;
                publishServiceState(undefined,undefined,{stationId:payload.removedStation,comparison:fareComparison,
                    ...(nycEnabled?{}:{catchmentDemand:catchmentSnapshot()})});
            }else{
                const previousRevision=revision;
                const previousImportEnvelopes=payload.fileLayoutReplacement===true&&!nycEnabled&&!careerClock&&!rushEnabled&&!arlEnabled&&
                    payload.persist===true&&payload.additive===false&&Number.isSafeInteger(payload.revision)&&payload.revision===revision+1
                    ?dailyLineEnvelopes():undefined;
                const unusedAddition=observeUnusedStopAddition(payload);
                removalStamp=null;fareComparison=emptyFareComparison();revision=payload.revision;
                updateNetwork(payload.lines,payload.stations,payload.additive===true&&!rushEnabled&&!arlEnabled,
                    previousImportEnvelopes,unusedAddition?.samples);
                if(Number.isSafeInteger(revision)&&revision>previousRevision)
                    removalStamp=unusedAddition?.stamp??captureRemovalStamp(payload.lines,payload.stations,revision);
            }
            if(payload.persist!==false)sendCheckpoint('build');
            break;
        }
        case 'SET_FLEET': {
            if(arlEnabled&&arlScore.done)break;
            const line = simLines[payload.id];
            if (!line || line.stationDistances.length < 2) break;
            const count=fleetSize(payload.count),requested=payload.request!==undefined||payload.revision!==undefined;
            if(requested){
                if(careerClock||rushEnabled||arlEnabled||payload.revision!==revision||
                    !Number.isSafeInteger(payload.request)||payload.request<=lastFleetRequest||
                    count!==payload.count||count===line.targetFleet)break;
                lastFleetRequest=payload.request;
            }
            removalStamp=null;
            if(count!==line.targetFleet)initialFormations.delete(line);
            line.targetFleet=count;
            fareComparison=emptyFareComparison();
            clearJourneyCache();
            arrangeFleet(line,!rushEnabled&&!arlEnabled);
            publishServiceState(undefined,requested?{id:line.id,request:payload.request,count}:undefined);
            break;
        }
        case 'SET_ARL':
            removalStamp=null;
            if(careerClock)break;
            arlEnabled=payload?.enabled===true;
            if(arlEnabled){
                rushEnabled=false;
                arlReplay=makeArlReplay(arlSource);arlScore=emptyArlScore();
                totalRidership=0;transfersDelivered=0;fareReceipts=0;servicePayments=0;operatingSpend=0;
                stationOverhead=0;lineAccounts=Object.create(null);dailyStationRidership={};dailyLineRidership={};
                // A new historical morning also starts a fresh hourly HUD sample.
                totalRevenue=0;totalOpex=0;cashflowPerHour=0;
                totalPassengerWaitTime=0;completedTrips=0;clearJourneyCache();
            }
            break;
        case 'SET_RUSH':
            removalStamp=null;
            if(careerClock)break;
            rushEnabled=payload.enabled===true;
            if(rushEnabled&&pace!==1){
                pace=1;
                if(simulationInterval!==null){
                    self.clearInterval(simulationInterval);
                    simulationInterval=self.setInterval(simulationTick,playbackInterval(1));
                }
            }
            rush=emptyRush();
            rushIndex=0;
            rushFallbackCache.clear();
            if(rushEnabled){totalRidership=0;transfersDelivered=0;fareReceipts=0;servicePayments=0;operatingSpend=0;stationOverhead=0;lineAccounts=Object.create(null);dailyStationRidership={};dailyLineRidership={};
                totalPassengerWaitTime=0;completedTrips=0;}
            break;
        case 'SET_INTERVAL': {
            const line=simLines[payload.id];
            if(!line)break;
            const interval=departureInterval(payload.interval);
            const requested=payload.request!==undefined||payload.revision!==undefined;
            if(requested&&(payload.revision!==revision||!Number.isSafeInteger(payload.request)||payload.request<1||interval!==payload.interval))break;
            if(interval!==line.interval){
                removalStamp=null;
                if(requested)matchUnrunFormation(line,interval);
                line.interval=interval;
                fareComparison=emptyFareComparison();
                line.service=newService();
                terminalDispatcher.invalidateSchedule(line.id);
                clearJourneyCache();
            }
            publishServiceState(requested?{id:line.id,request:payload.request,interval}:undefined);
            break;
        }
        case 'BUILD_INFRASTRUCTURE':
            if(Number.isFinite(payload?.cost)&&payload.cost>=0)budget=careerClock?postCareerCash(budget,-Math.round(payload.cost*100)):budget-payload.cost;
            break;
        case 'SET_CITY':
            removalStamp=null;
            nycEnabled=payload?.city==='new-york';
            if(nycEnabled){simTime=25200;self.postMessage({type:'PLACEMAP_UNAVAILABLE'});}
            break;
        case 'RETRY_BANGKOK_DEMAND': {
            const request=payload?.request;
            if(nycEnabled||rushEnabled||arlEnabled||typeof self.fetch!=='function'||
                placesState!=='unavailable'||activePlacesRetry!==undefined||!Number.isSafeInteger(request)||request<=lastPlacesRetry)break;
            // Initial load and ordinary renderer GETs remain single-shot. Only a player retry may reopen a failed load.
            lastPlacesRetry=request;activePlacesRetry=request;placesLoad=undefined;void loadPlaces(request);
            break;
        }
        case 'GET_DEMAND_GRID':
            if(nycEnabled){
                if(typeof self.fetch==='function')void loadNycData();
                // A new renderer may have missed the active pack's first publication.
                if(nycDemand&&DEMAND_GRID)self.postMessage({type:'DEMAND_GRID_DATA',payload:DEMAND_GRID});
                break;
            }
            if(typeof self.fetch==='function'){
                void loadPlaces();
                if(DEMAND_GRID)self.postMessage({type:'DEMAND_GRID_DATA',payload:DEMAND_GRID});
            }else{
                if(!DEMAND_GRID)createDemandGrid();
                self.postMessage({type:'DEMAND_GRID_DATA',payload:DEMAND_GRID});
            }
            break;
        case 'PLAN_JOURNEY': {
            const networkAtRequest=revision,epochAtRequest=plannerEpoch;
            // The caller stamp is correlation, not permission to plan against
            // a previous schedule. The private epoch guards the async load.
            const stamp=Number.isSafeInteger(payload.dispatchRevision)&&payload.dispatchRevision>=0?
                {dispatchRevision:payload.dispatchRevision}:{};
            const plan=(graph:WalkGraph|null)=>{
                if(revision!==networkAtRequest||plannerEpoch!==epochAtRequest){
                    const reason=revision!==networkAtRequest?'The network changed. Plan this trip again.':
                        'Service or the game clock changed. Plan this trip again.';
                    self.postMessage({type:'JOURNEY_PLAN_RESULT',payload:{request:payload.request,...stamp,stale:true,reason}});
                    return;
                }
                handlePlanJourney(payload.origin,payload.destination,payload.request,graph,stamp);
            };
            if(typeof self.fetch==='function')void loadWalkingData().then(plan);
            else plan(null);
            break;
        }
        case 'PLAN_FULL_WALK':
            if(typeof self.fetch==='function')void loadWalkingData(payload.retryGraph===true).then(graph=>{
                const walk=graph?.plan(payload.origin,[payload.destination],false,8000)[0]??null;
                self.postMessage({type:'FULL_WALK_RESULT',payload:{request:payload.request,walk}});
            });
            break;
        case 'PLAN_DRIVE':
            if(typeof self.fetch==='function')void loadDrivingData(payload.retryGraph===true).then(graph=>{
                const road=graph?.plan(payload.origin,payload.destination)??null;
                self.postMessage({type:'DRIVE_PLAN_RESULT',payload:{request:payload.request,road}});
            });
            break;
        case 'GET_NYC_COHORT':
            queryNycCohort(payload??{});
            break;
        case 'GET_DEMAND_DETAILS':
            handleGetDemandDetails(payload.coords,payload.sampleCoords,!nycEnabled&&Number.isSafeInteger(payload.request)?payload.request:undefined);
            break;
    }
};

// --- NETWORK & INITIALIZATION ---
type RemovalStamp={revision:number;lines:string[];stations:{id:number;json:string}[]};
let removalStamp:RemovalStamp|null=null;
const ordinarySandbox=()=>!rushEnabled&&!arlEnabled&&!careerClock;
const own=(value:object,key:string)=>Object.prototype.hasOwnProperty.call(value,key);
const onlyKeys=(value:unknown,keys:readonly string[]):value is Record<string,any>=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>keys.includes(k));
const dense=(value:unknown):value is unknown[]=>Array.isArray(value)&&Object.keys(value).length===value.length;
const finiteIn=(value:unknown,min:number,max:number):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;
const canonicalId=(id:unknown):id is number=>finiteIn(id,0,10_000_000)&&Number.isSafeInteger(id);
function canonicalPoint(c:unknown):boolean{
    return Array.isArray(c)&&c.length===2&&dense(c)&&finiteIn(c[0],-180,180)&&finiteIn(c[1],-85.1,85.1);
}
// Record bounded raw canonical features in original array order. In particular,
// default normalization isn't used to equate absent metadata with changed data.
function captureRemovalStamp(lines:Feature<LineString>[],stations:Feature<Point>[],revision:number):RemovalStamp|null{
    if(!ordinarySandbox()||!Array.isArray(lines)||!Array.isArray(stations)||lines.length+stations.length>1000||!dense(lines)||!dense(stations))return null;
    const result:RemovalStamp={revision,lines:[],stations:[]};
    let size=0;
    for(const kind of ['lines','stations'] as const){
        const ids=new Set<number>();
        for(const f of (kind==='lines'?lines:stations)){
            if(!onlyKeys(f,['type','id','properties','geometry'])||f.type!=='Feature'||!canonicalId(f.id)||ids.has(f.id)||
                !onlyKeys(f.geometry,['type','coordinates']))return null;
            ids.add(f.id);
            const p=f.properties,g=f.geometry;
            if(kind==='lines'){
                const points=g.coordinates;
                if(g.type!=='LineString'||!Array.isArray(points)||points.length<2||points.length>500||!dense(points))return null;
                for(const point of points)if(!canonicalPoint(point))return null;
                if(!onlyKeys(p,['id','color','cost','elevation','buildMethod','trackCount','fleet','interval','sharedWith','speedZones'])||
                    p.id!==f.id||typeof p.color!=='string'||!/^#[a-f0-9]{6}$/i.test(p.color)||!finiteIn(p.cost,0,1e12)||
                    !finiteIn(p.elevation,-40,40)||!['single','parallel','quad'].includes(p.trackCount)||
                    !['tbm','viaduct','cut-and-cover'].includes(p.buildMethod)||
                    own(p,'fleet')&&fleetSize(p.fleet)!==p.fleet||
                    own(p,'interval')&&departureInterval(p.interval)!==p.interval||
                    own(p,'sharedWith')&&(!canonicalId(p.sharedWith)||p.sharedWith===0))return null;
                if(own(p,'speedZones')){
                    if(!Array.isArray(p.speedZones)||p.speedZones.length>500||!dense(p.speedZones))return null;
                    for(const z of p.speedZones)if(!onlyKeys(z,['fromIndex','toIndex','speedKph'])||
                        !Number.isInteger(z.fromIndex)||!Number.isInteger(z.toIndex)||z.fromIndex<0||z.toIndex<=z.fromIndex||
                        z.toIndex>=points.length||!finiteIn(z.speedKph,Number.MIN_VALUE,500))return null;
                }
            }else if(g.type!=='Point'||!canonicalPoint(g.coordinates)||!onlyKeys(p,['id','name','cost'])||
                p.id!==f.id||typeof p.name!=='string'||!p.name.length||p.name.length>80||p.name.trim()!==p.name||
                !finiteIn(p.cost,0,1e12))return null;
            const json=JSON.stringify(f);
            if((size+=json.length)>128*1024)return null;
            if(kind==='lines')result.lines.push(json);
            else result.stations.push({id:f.id,json});
        }
    }
    return result;
}
function preserveAfterUnusedStationRemoval(payload:any):boolean{
    const id=payload.removedStation,old=removalStamp;
    if(!ordinarySandbox()||!old||old.revision!==revision||!Number.isSafeInteger(payload.revision)||payload.revision!==revision+1||
        payload.persist!==true||payload.additive!==false||!canonicalId(id)||payload.lines?.length!==old.lines.length||
        payload.stations?.length!==old.stations.length-1)return false;
    const target=simStations[id],queue=stationQueues[id];
    if(!target||!queue||queue.length||target.lines.size||dailyStationRidership[id]||stationTransfers(id).length||
        Object.values(NYC_PLATFORM).some(point=>samePlatformPoint(point,target.coords))||
        Object.values(simLines).some(line=>line.coords.some(([x,y])=>x===target.coords[0]&&y===target.coords[1]))||
        inspector.events(id).length||Object.keys(inspector.byLine(id)).length||
        Object.values(activeIncidents).some(incident=>incident.targetId===id&&incident.type==='extra_dwell')||
        Object.values(allPassengers).some(p=>p.originStationId===id||p.destinationStationId===id||
            p.route?.legs.some(leg=>leg.fromStationId===id||leg.toStationId===id)))return false;
    const next=captureRemovalStamp(payload.lines,payload.stations,payload.revision);
    const previousStations=old.stations.filter(s=>s.id!==id);
    if(!next||previousStations.length!==next.stations.length||
        !old.lines.every((line,i)=>line===next.lines[i])||
        !previousStations.every((station,i)=>station.json===next.stations[i].json))return false;
    delete simStations[id];
    delete stationQueues[id];
    plannerEpoch++; // Existing forecasts are still valid; in-flight replies belong to the prior revision.
    removalStamp=next;
    return true;
}

type RetainedStationSamples={stationId:number;comparison:ReturnType<typeof emptyFareComparison>;
    catchmentDemand?:ReturnType<typeof catchmentSnapshot>;addition?:true};

function observeUnusedStopAddition(payload:any):{stamp:RemovalStamp;samples:RetainedStationSamples}|undefined{
    const id=payload.addedStation,old=removalStamp;
    if((!fareComparison.samples&&!catchmentAttempts)||!ordinarySandbox()||!old||old.revision!==revision||!canonicalId(id)||id===0||simStations[id]||
        !Number.isSafeInteger(payload.revision)||payload.revision!==revision+1||payload.removedStation!==undefined||
        payload.persist!==true||payload.additive!==true||payload.fileLayoutReplacement===true||
        !Array.isArray(payload.lines)||payload.lines.length!==old.lines.length||
        !Array.isArray(payload.stations)||payload.stations.length!==old.stations.length+1)return;
    const station=payload.stations.at(-1),coords=station?.geometry?.coordinates;
    if(station?.id!==id||station.properties?.name!==`Station ${id}`||station.properties.cost!==STATION_BUILD_COST||
        !canonicalPoint(coords)||Object.values(simStations).some(before=>turfDistance(before.coords,coords)<4)||
        Object.values(NYC_PLATFORM).some(point=>samePlatformPoint(point,coords))||
        Object.values(simLines).some(line=>line.coords.some(([x,y])=>x===coords[0]&&y===coords[1])))return;
    const stamp=captureRemovalStamp(payload.lines,payload.stations,payload.revision);
    if(!stamp||!old.lines.every((line,i)=>line===stamp.lines[i])||
        !old.stations.every((entry,i)=>entry.json===stamp.stations[i].json))return;
    return {stamp,samples:{stationId:id,comparison:fareComparison,addition:true,
        ...(nycEnabled?{}:{catchmentDemand:catchmentSnapshot()})}};
}

type ImportRailEnvelope={west:number;east:number;south:number;north:number};
function operatingRailEnvelope(line:SimLine|undefined):ImportRailEnvelope|undefined{
    if(!line||!Number.isFinite(line.length)||line.length<=0)return;
    const calls=line.stationDistances,first=calls[0],last=calls.at(-1);
    if(!first||!last||!(last.distance>first.distance))return;
    const anchors=new Set<string>();
    for(const {id} of calls){
        const point=simStations[id]?.coords;
        if(!point||!Number.isFinite(point[0])||!Number.isFinite(point[1]))return;
        anchors.add(point[0]+','+point[1]);
    }
    if(anchors.size<2)return;
    let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity;
    for(const [lng,lat] of line.coords){
        if(!Number.isFinite(lng)||Math.abs(lng)>180||!Number.isFinite(lat)||Math.abs(lat)>90)return;
        west=Math.min(west,lng);east=Math.max(east,lng);south=Math.min(south,lat);north=Math.max(north,lat);
    }
    if(!Number.isFinite(west)||east-west>180)return; // Uncertain envelope across the antimeridian.
    return {west,east,south,north};
}
function separatedImportRails(a:ImportRailEnvelope,b:ImportRailEnvelope){
    const rad=Math.PI/180,earth=6_371_000;
    const gapLat=Math.max(0,a.south-b.north,b.south-a.north);
    const gapLon=Math.min(Math.max(0,a.west-b.east,b.west-a.east),a.west+360-b.east,b.west+360-a.east);
    const farthestLatitude=Math.max(Math.abs(a.south),Math.abs(a.north),Math.abs(b.south),Math.abs(b.north));
    // Lower bounds for every pair in the route envelopes, with a full modeled
    // walk-access radius of separation. Overlapping/nearby routes are ambiguous,
    // including round-trips and different stops on the same physical alignment.
    const lowerLat=earth*gapLat*rad;
    const lowerLon=2*earth*Math.asin(Math.cos(farthestLatitude*rad)*Math.sin(gapLon*rad/2));
    return Math.max(lowerLat,lowerLon)>MAX_ACCESS_METERS;
}
function dailyLineEnvelopes(){
    const prior=new Map<string,ImportRailEnvelope>();
    for(const [id,legs] of Object.entries(dailyLineRidership)){
        if(legs<=0)continue;
        const line=operatingRailEnvelope(simLines[id]);if(line)prior.set(id,line);
    }
    return prior;
}
type CareerStopCommand={request:number;baseRevision:number;station:Feature<Point>;
    lines:Feature<LineString>[];stations:Feature<Point>[]};
const sameStopCoordinate=(a:unknown,b:number[])=>Array.isArray(a)&&a.length===2&&a[0]===b[0]&&a[1]===b[1];
function sameCareerStopBase(lines:CareerStopCommand['lines'],stations:CareerStopCommand['stations']){
    // Validate the actual live routing base, not just the foreground's version token.
    // A successful command adds one station; it cannot sneak in a schedule or line change.
    if(!Array.isArray(lines)||!Array.isArray(stations)||lines.length+stations.length>=1000||
        lines.length!==Object.keys(simLines).length||stations.length!==Object.keys(simStations).length)return false;
    const seenStations=new Set<number>(),seenLines=new Set<number>();
    for(const f of stations){
        const id=f?.properties?.id,prior=simStations[id];
        if(!Number.isSafeInteger(id)||f.id!==id||f.type!=='Feature'||f.geometry?.type!=='Point'||
            !prior||seenStations.has(id)||f.properties.name!==prior.name||!sameStopCoordinate(f.geometry.coordinates,prior.coords))return false;
        seenStations.add(id);
    }
    for(const f of lines){
        const id=f?.properties?.id,prior=simLines[id],points=f?.geometry?.coordinates;
        if(!Number.isSafeInteger(id)||f.id!==id||f.type!=='Feature'||f.geometry?.type!=='LineString'||!prior||seenLines.has(id)||
            f.properties.sharedWith!==prior.sharedWith||fleetSize(f.properties.fleet)!==prior.targetFleet||
            departureInterval(f.properties.interval)!==prior.interval||!Array.isArray(points)||points.length!==prior.coords.length||
            !prior.coords.every((point,i)=>sameStopCoordinate(points[i],point)))return false;
        if(prior.sharedWith===undefined&&JSON.stringify(makeSpeedSpans(normalizeSpeedZones(f.properties.speedZones,points.length),prior.chainage))!==
            JSON.stringify(prior.speedSpans))return false;
        seenLines.add(id);
    }
    return true;
}
function buildCareerStop(command:CareerStopCommand|undefined){
    if(!careerClock||rushEnabled||arlEnabled||!command||!Number.isSafeInteger(command.request)||command.request<=lastCareerStopRequest)return;
    const {request,baseRevision,station,lines,stations}=command;
    lastCareerStopRequest=request;
    const stationId=station?.properties?.id;
    const receipt=(result:CareerStopReceipt)=>self.postMessage({type:'CAREER_STOP_RESULT',payload:result});
    const identity={request,baseRevision,stationId};
    const coords=station?.geometry?.coordinates,availableCents=Math.round(budget*100);
    if(baseRevision!==revision||!Number.isSafeInteger(baseRevision+1)||!Number.isSafeInteger(availableCents)||
        !Number.isSafeInteger(stationId)||stationId<1||stationId>10_000_000||!!simStations[stationId]||
        station?.id!==stationId||station.type!=='Feature'||station.geometry?.type!=='Point'||
        station.properties.cost!==STATION_BUILD_COST||station.properties.name!==`Station ${stationId}`||
        !Array.isArray(coords)||coords.length!==2||!Number.isFinite(coords[0])||!Number.isFinite(coords[1])||
        Math.abs(coords[0])>180||Math.abs(coords[1])>85.1||
        Object.values(simStations).some(prior=>turfDistance(prior.coords,coords)<4)||!sameCareerStopBase(lines,stations)){
        receipt({...identity,result:'unavailable'});
        return;
    }
    if(availableCents<STATION_BUILD_COST_CENTS){
        receipt({...identity,result:'funds',availableCents});
        return;
    }
    const observations:unknown[]=[];
    careerBuildObservations=observations;
    try{
        fareComparison=emptyFareComparison();
        revision=baseRevision+1;
        budget=postCareerCash(budget,-STATION_BUILD_COST_CENTS);
        updateNetwork(lines,[...stations,station],true);
    }finally{careerBuildObservations=undefined;}
    receipt({...identity,result:'accepted',revision,progress:{simTime,budget,careerClock}});
    for(const packet of observations)self.postMessage(packet);
}

type CareerTrackCommand={request:number;baseRevision:number;line:Feature<LineString>;
    lines:Feature<LineString>[];stations:Feature<Point>[]};
function buildCareerTrack(command:CareerTrackCommand|undefined){
    if(!careerClock||rushEnabled||arlEnabled||!command||!Number.isSafeInteger(command.request)||command.request<=lastCareerTrackRequest)return;
    const {request,baseRevision,line,lines,stations}=command;
    lastCareerTrackRequest=request;
    const lineId=line?.id, p=line?.properties, points=line?.geometry?.coordinates;
    const costCents=p?.cost*100,availableCents=Math.round(budget*100);
    const identity={request,baseRevision,lineId,costCents};
    const receipt=(result:CareerTrackReceipt)=>self.postMessage({type:'CAREER_TRACK_RESULT',payload:result});
    // This is an authorization for the exact prepared game quote, not a second survey.
    // Validate the submitted topology before spending; nothing is billed on a rejected message.
    let valid=false;
    try{
        valid=baseRevision===revision&&Number.isSafeInteger(baseRevision+1)&&Number.isSafeInteger(availableCents)&&
            typeof lineId==='number'&&Number.isSafeInteger(lineId)&&lineId>0&&!simLines[lineId]&&line.type==='Feature'&&p&&
            p.id===lineId&&p.sharedWith===undefined&&p.fleet===undefined&&p.interval===undefined&&
            typeof p.color==='string'&&/^#[a-f0-9]{6}$/i.test(p.color)&&Number.isSafeInteger(p.elevation)&&
            finiteIn(p.elevation,-40,40)&&['single','parallel','quad'].includes(p.trackCount)&&
            (p.buildMethod==='viaduct'&&p.elevation>=0||p.buildMethod==='tbm'&&p.elevation<0||
                p.buildMethod==='cut-and-cover'&&p.elevation<=0)&&
            Number.isSafeInteger(p.cost)&&Number.isSafeInteger(costCents)&&costCents>0&&
            Array.isArray(points)&&points.length>=2&&points.length<=500&&dense(points)&&line.geometry.type==='LineString'&&
            points.every((point,i)=>canonicalPoint(point)&&(!i||!sameStopCoordinate(point,points[i-1])))&&
            sameCareerStopBase(lines,stations);
        if(valid)normalizeSpeedZones(p.speedZones,points.length);
    }catch{valid=false;}
    if(!valid){receipt({...identity,result:'unavailable'});return;}
    if(availableCents<costCents){receipt({...identity,result:'funds',availableCents});return;}
    const observations:unknown[]=[];
    careerBuildObservations=observations;
    try{
        fareComparison=emptyFareComparison();
        revision=baseRevision+1;
        budget=postCareerCash(budget,-costCents);
        updateNetwork([...lines,line],stations,true);
    }finally{careerBuildObservations=undefined;}
    receipt({...identity,result:'accepted',revision,progress:{simTime,budget,careerClock}});
    for(const packet of observations)self.postMessage(packet);
}

function updateNetwork(lineFeatures: Feature<LineString>[], stationFeatures: Feature<Point>[], additive=false,
    previousImportEnvelopes?:Map<string,ImportRailEnvelope>,unusedAddition?:RetainedStationSamples) {
    observedQueueRevision=-1;selectedQueueMemo.clear();
    clearJourneyCache();
    nycAccessCache.clear();
    // Do not compute with old served anchors if the active pack switches during rebuild.
    nycSampleTopology=undefined;nycSampleAccess=undefined;
    const oldLines=additive?{...simLines}:null;
    const oldQueues=additive?{...stationQueues}:null;
    // Topology is rebuilt first; runtime state is kept only if every existing
    // boarding/stopping geometry and shared-track family stays valid.

    Object.keys(simLines).forEach(id => delete simLines[id]);
    Object.keys(simStations).forEach(id => delete simStations[id]);
    Object.keys(stationQueues).forEach(id => delete stationQueues[id]);

    stationFeatures.forEach(f => {
        const id = f.properties.id;
        simStations[id] = { id, coords: f.geometry.coordinates, name: f.properties.name, lines: new Set() };
        stationQueues[id] = [];
    });

    const anchors=indexTrackStops(Object.values(simStations));
    lineFeatures.forEach(f => {
        const id = f.properties.id,lineCoords=f.geometry.coordinates;
        const {distance:traveled,chainage,stops:stationDistances}=walkTrackChainage(lineCoords,anchors,turfDistance);

        const speedSpans=f.properties.sharedWith===undefined?
            makeSpeedSpans(normalizeSpeedZones(f.properties.speedZones,lineCoords.length),chainage):[];
        const stops=servedStops(stationDistances,Number.isInteger(f.properties.sharedWith));
        stops.forEach(stop=>simStations[stop.id].lines.add(id));
        simLines[id] = { id, coords: lineCoords, chainage, length: traveled, speedSpans, sharedWith:f.properties.sharedWith, stationDistances:stops, targetFleet: fleetSize(f.properties.fleet), interval:departureInterval(f.properties.interval),service:newService() };
    });

    // A shared service rides the original geometry. Do not trust any copied
    // or stale limits on the operating pattern, including if it appears first.
    for(const line of Object.values(simLines))if(line.sharedWith!==undefined){
        line.speedSpans=simLines[line.sharedWith]?.speedSpans??[];
    }

    setStationTransfers();
    withinTransferBudget=createRailTransferBound(Object.values(simLines),stationTransfers);
    const keep=oldLines&&oldQueues&&Object.keys(oldLines).every(key=>{
        const before=oldLines[key],after=simLines[key];
        return after&&before.sharedWith===after.sharedWith&&before.interval===after.interval&&
            before.targetFleet===after.targetFleet&&JSON.stringify(before.speedSpans)===JSON.stringify(after.speedSpans)&&before.coords.length===after.coords.length&&
            before.coords.every(([x,y],i)=>x===after.coords[i][0]&&y===after.coords[i][1])&&
            before.stationDistances.length===after.stationDistances.length&&
            before.stationDistances.every((stop,i)=>stop.id===after.stationDistances[i].id&&stop.index===after.stationDistances[i].index);
    })&&Object.keys(oldQueues).every(key=>key in simStations)&&Object.values(simLines).every(line=>
        oldLines[line.id]||line.sharedWith===undefined);
    if(keep){
        for(const key of Object.keys(oldLines))simLines[key].service=oldLines[key].service;
        for(const key of Object.keys(oldQueues))stationQueues[key]=oldQueues[key];
        // New services here are independent; existing reservations and held
        // terminal queues stay valid, including during a live network edit.
        Object.values(simLines).filter(line=>!oldLines[line.id]).forEach(line=>arrangeFleet(line));
    }else{
        inspector.reset(simTime);
        Object.keys(allPassengers).forEach(id=>delete allPassengers[id]);
        trains.length=0;
        terminalDispatcher.configure(rushEnabled?[]:Object.values(simLines));
        Object.values(simLines).forEach(line=>arrangeFleet(line));
    }
    const served=Object.values(simStations).filter(station=>[...station.lines].some(id=>simLines[id]?.stationDistances.length>=2));
    if(nycEnabled&&!careerClock&&!rushEnabled&&!arlEnabled&&served.length>=2&&
        lineFeatures.length+stationFeatures.length<=NYC_FIRST_SERVICE_MAX_LAYOUT){
        nycSampleTopology={revision,served};refreshNycSampleAccess();
    }
    // Rebuild only when tracks or stations change, never for each passenger.
    localCatchments=rushEnabled?[]:buildStationCatchments(served.map(s=>({id:s.id,coords:s.coords as CatchmentStop['coords']})));
    catchmentAttempts=0;catchmentRail=0;
    refreshBuildingAccess();
    // Even an exact raw addition must keep the compiled rail and yield an unserved stop.
    const previousCatchment=unusedAddition?.catchmentDemand;
    const currentCatchment=previousCatchment?catchmentSnapshot():undefined;
    const additionSamples=keep&&unusedAddition&&simStations[unusedAddition.stationId]?.lines.size===0&&
        (!previousCatchment||previousCatchment.stops===currentCatchment?.stops&&previousCatchment.source===currentCatchment.source)
        ?unusedAddition:undefined;
    if(additionSamples){
        fareComparison=additionSamples.comparison;
        if(previousCatchment){catchmentAttempts=previousCatchment.attempts;catchmentRail=previousCatchment.rail;}
    }
    if(previousImportEnvelopes){
        // A reused ID on a demonstrably different railway must not inherit its daily legs.
        for(const [id,before] of previousImportEnvelopes){
            const now=operatingRailEnvelope(simLines[id]);
            if(now&&separatedImportRails(before,now))delete dailyLineRidership[id];
        }
        const importedLineRidership=Object.fromEntries(Object.keys(simLines).map(id=>[id,dailyLineRidership[id]??0]));
        publishServiceState(undefined,undefined,undefined,importedLineRidership);
    }else publishServiceState(undefined,undefined,additionSamples);
}

function trainPlacement(line:SimLine,index:number,fresh:boolean,timed:boolean,staged:boolean){
    const distance=fresh?(line.length/line.targetFleet)*index:line.stationDistances[0].distance;
    const at=timed&&index%2!==0?line.stationDistances.length-1:0;
    const direction:Train['direction']=at!==0?-1:1;
    const state:Train['state']=staged?'dwelling':'moving';
    return {distanceAlongLine:staged?line.stationDistances[at].distance:distance,
        direction,state,currentStationIndex:staged?at:-1,terminalBoardingDeferred:staged};
}

function matchUnrunFormation(line:SimLine,interval:number){
    const timed=line.interval>0,next=interval>0;
    // Only a pristine independent Sandbox fleet can still use its cold layout.
    // Opening, pausing or editing a live train never repositions it.
    if(timed===next||careerClock||rushEnabled||arlEnabled||hasProcessedTick||simulationInterval!==null||
        !initialFormations.has(line)||line.sharedWith!==undefined||
        Object.values(simLines).some(other=>other.sharedWith===line.id)||
        line.stationDistances.length<2||!Number.isFinite(line.length)||line.length<=0)return;
    const fleet=trains.filter(t=>t.lineId===line.id);
    if(fleet.length!==line.targetFleet||!fleet.every((t,i)=>{
        const place=trainPlacement(line,i,true,timed,timed);
        return t.speed===0&&t.dwellTimeRemaining===0&&!t.passengers.length&&!t.retiring&&!t.retired&&
            t.visitBoarded===undefined&&t.visitDenied===undefined&&t.capacity===TRAIN_CAPACITY&&
            t.distanceAlongLine===place.distanceAlongLine&&t.direction===place.direction&&
            t.state===place.state&&t.currentStationIndex===place.currentStationIndex&&
            t.terminalBoardingDeferred===place.terminalBoardingDeferred;
    }))return;
    // Update the same train objects. IDs, queues, money and dispatch clocks are
    // not recreated; subsequent service reports follow the existing edit path.
    fleet.forEach((t,i)=>Object.assign(t,trainPlacement(line,i,true,next,next)));
}

function arrangeFleet(line: SimLine,stageAutoAdditions=false) {
    if (line.stationDistances.length < 2 || line.length <= 0) return;
    const current = trains.filter(t => t.lineId === line.id && !t.retired);
    current.forEach((t, i) => { t.retiring = i >= line.targetFleet; });
    const timed=line.interval>0||terminalDispatcher.protected(line.id);
    // Preserve pre-positioned initial fleets. An independent Auto train added
    // to an existing fleet starts at the first terminal, so it must visit the
    // platform before heading out, including if the interval is edited again.
    const staged=timed||(stageAutoAdditions&&current.length>0);
    if(!hasProcessedTick&&!stageAutoAdditions&&!current.length)initialFormations.add(line);
    for (let i = current.length; i < line.targetFleet; i++) {
        trains.push({id:nextTrainId++,lineId:line.id,...trainPlacement(line,i,!current.length,timed,staged),
            speed:0,dwellTimeRemaining:0,passengers:[],capacity:arlEnabled?ARL_CAPACITY:TRAIN_CAPACITY,retiring:false});
    }
}

function serviceSnapshot() {
    const counts:Record<string,{active:number;retiring:number;headway:number|null;platformWait:number|null;
        missed:number;recent:Departure[];signalHeld:number;signalSeconds:number;runningLimited:number;dispatchReliability?:DispatchReliabilityStats}>={};
    for(const line of Object.values(simLines)){
        const s=line.service;
        counts[line.id]={active:0,retiring:0,headway:s.spacingSamples?s.spacingSum/s.spacingSamples:null,
            platformWait:s.waitSamples?s.waitSum/s.waitSamples:null,missed:s.missed,recent:s.recent,signalSeconds:terminalDispatcher.stats(line.id).signalSeconds,signalHeld:0,runningLimited:line.runningLimited??0,
            ...(line.interval>0?{dispatchReliability:s.dispatch.snapshot()}:{})};
    }
    for(const t of trains){
        const count=counts[t.lineId];
        if(count){
            count.active++;if(t.retiring)count.retiring++;
            // Pending slot outcomes belong to processed ticks. Live holds
            // describe eligible trains even when setup is edited while paused.
            if(hasLiveSignalHold(t,simLines[t.lineId]))count.signalHeld++;
        }
    }
    return counts;
}
function publishServiceState(scheduleAck?:{id:number|string;request:number;interval:number},
    fleetAck?:{id:number|string;request:number;count:number},
    retainedFareComparison?:RetainedStationSamples,
    importedLineRidership?:Record<string,number>) {
    publishNetworkObservation({type:'SERVICE_STATE',revision,payload:serviceSnapshot(),...(scheduleAck?{scheduleAck}:{}),...(fleetAck?{fleetAck}:{}),
        ...(retainedFareComparison?{retainedFareComparison}:{}),...(importedLineRidership?{importedLineRidership}:{})});
    publishInspector();
}

function catchmentSnapshot(){
    return {stops:places?placedAccess.length:localCatchments.length,attempts:catchmentAttempts,rail:catchmentRail,
        source:typeof self.fetch==='function'?placesState:'fixture'};
}

function createDemandGrid() {
    // FIX: Explicitly type `grid` as `FeatureCollection<Point>` to prevent TypeScript from widening the `type` property to `string`.
    const grid: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
    for(const {coords,weight} of sandboxPopulationGrid()){
        grid.features.push({type:'Feature',geometry:{type:'Point',coordinates:coords},properties:{demand:weight}});
        TOTAL_DEMAND+=weight;
        demandCumulative.push(TOTAL_DEMAND);
    }
    DEMAND_GRID = grid;
}

// --- CORE SIMULATION ---

function simulationTick() {
    hasProcessedTick=true;
    simTime += TICK_SECONDS;inspector.setTime(simTime);

    // Daily/hourly updates
    const currentHour = Math.floor((simTime % 86400) / 3600);
    if (Math.floor(simTime / 86400) > Math.floor(lastDayRollover / 86400)) {
        dailyStationRidership = {};
        dailyLineRidership = {};
        lastDayRollover = simTime;
    }

    if(arlEnabled)spawnArl();else if(rushEnabled)spawnRush();else spawnPassengers(currentHour);
    updateTrains();
    clockServicesTime=-1;
    updateEconomics();
    for (let i = trains.length - 1; i >= 0; i--) if (trains[i].retired) trains.splice(i,1);
    checkForIncidents();

    if(arlEnabled){
        arlScore.waiting=Object.values(stationQueues).reduce((n,q)=>n+q.length,0);
        arlScore.onboard=trains.reduce((n,t)=>n+t.passengers.length,0);
        if(simTime>=ARL_DRAIN_END){
            arlScore.done=true;
            if(simulationInterval!==null){self.clearInterval(simulationInterval);simulationInterval=null;}
        }
    }
    if(rushEnabled&&simTime>=RUSH_END&&!rush.done){
        rush.done=true;rush.passed=rushPass(rush,budget);
        if(simulationInterval){self.clearInterval(simulationInterval);simulationInterval=null;}
    }
    // Prepare data for main thread
    const trainFeatures = trains.map(t => {
        const line=simLines[t.lineId],d=t.distanceAlongLine;
        const coords=sampleTrackChainage(line.coords,line.chainage,d);
        const loadFactor=t.passengers.length/t.capacity;
        const before=sampleTrackChainage(line.coords,line.chainage,Math.max(0,d-14));
        const after=sampleTrackChainage(line.coords,line.chainage,Math.min(line.length,d+14));
        const bearing=before&&after?Math.atan2(before[1]-after[1],after[0]-before[0])*180/Math.PI:0;
        return {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: coords || [0,0] },
            properties: { id: t.id, loadFactor, bearing }
        };
    });

    const queueSizes: { [key: string]: number } = {};
    Object.keys(stationQueues).forEach(id => {
        queueSizes[id] = stationQueues[id].reduce((count,p)=>count+Number(p.readyAt<=simTime),0);
    });
    observedQueueRevision=revision;observedQueueTime=simTime;selectedQueueMemo.clear();

    // Only publish a completed negative bound for this actual topology and active pack.
    const maxSampleAccessStops=nycEnabled&&!careerClock&&!rushEnabled&&!arlEnabled&&nycDemandState==='ready'&&
        nycSampleAccess?.topology.revision===revision&&nycSampleAccess.dataset===activeNycSample?nycSampleAccess.max:undefined;
    self.postMessage({
        type: 'TICK',
        payload: {
            trains: { type: 'FeatureCollection', features: trainFeatures },
            revision,
            simTime,
            stationQueues: queueSizes,
            services: serviceSnapshot(),
            totalRidership,
            transfersDelivered,
            rush:rushEnabled?{...rush}:undefined,
            arl:arlEnabled?{...arlScore}:undefined,
            sandboxModes:rushEnabled?undefined:{...sandboxModes},
            nycDemand:nycEnabled?{state:nycDemandState,jobs:nycDemand?.total??0,mappedAlternatives:!!nycGround,
                ...(maxSampleAccessStops===undefined?{}:{maxSampleAccessStops})}:undefined,
            catchmentDemand:nycEnabled||rushEnabled?undefined:catchmentSnapshot(),
            fareReceipts,
            servicePayments,
            fareCents:careerClock?CAREER_RULES.fareCents:rushEnabled?undefined:sandboxFare,
            fareComparison:rushEnabled?undefined:fareComparison,
            operatingSpend,
            stationOverhead,
            lineAccounts,
            careerClock:careerClock??undefined,
            funding:rushEnabled||arlEnabled||careerClock?undefined:funding,
            budget,
            cashflowPerHour,
            avgWaitTime: completedTrips > 0 ? totalPassengerWaitTime / completedTrips : 0,
            dailyStationRidership,
            dailyLineRidership,
        }
    });
    publishInspector();
}

function toward(line:SimLine,direction:1|-1){return line.stationDistances[direction===1?line.stationDistances.length-1:0].id;}
function hasLiveSignalHold(t:Train,line:SimLine){
    if(t.retired||(t.retiring&&!t.passengers.length)||t.state!=='dwelling'||!terminalDispatcher.protected(line.id))return false;
    const terminal=terminalIndex(t,line);
    return terminal!==-1&&terminalDispatcher.isHolding(t.id,line.id,terminal,line.interval);
}
function observeAutoDepartureSpace(station:SimStation,relevant:readonly Train[]){
    if(careerClock||rushEnabled||arlEnabled)return;
    const candidates:{train:Train;line:SimLine;terminal:0|1}[]=[],only=new Set<SimLine>();
    for(const t of relevant){
        if(t.retired||t.retiring||t.state!=='dwelling'||!(t.dwellTimeRemaining<=TICK_SECONDS))continue;
        const line=simLines[t.lineId];
        if(!line||line.interval!==0||line.sharedWith!==undefined||terminalDispatcher.protected(line.id))continue;
        const terminal=terminalIndex(t,line);
        if(terminal===-1||line.stationDistances[t.currentStationIndex]?.id!==station.id)continue;
        candidates.push({train:t,line,terminal});only.add(line);
    }
    if(!candidates.length)return;
    const yards=independentAutoYards(Object.values(simLines),only);
    for(const t of relevant){
        if(t.retired)continue;
        const line=simLines[t.lineId],yard=yards.get(line);
        if(yard)observeAutoYardTrain(t,yard,t.state==='dwelling'?terminalIndex(t,line):-1);
    }
    const waiting=candidates.filter(({train,line,terminal})=>{
        const yard=yards.get(line);
        return yard&&!canReleaseAutoYard(train,yard,terminal);
    });
    if(!waiting.length)return;
    const first=waiting[0],singleDirection=waiting.every(w=>w.line===first.line&&w.terminal===first.terminal);
    const status:AutoDepartureSpace={count:waiting.length,...(singleDirection?{lineId:first.line.id,
        toward:toward(first.line,first.train.direction)}:{})};
    return {status,ids:new Set(waiting.map(w=>w.train.id))};
}
function upcomingAt(station:SimStation,selectedStationOnly:boolean){
    const relevant=trains.filter(t=>station.lines.has(t.lineId)),heldDepartures:HeldDeparture[]=[];
    for(const t of relevant){
        const line=simLines[t.lineId];
        if(!line||t.retiring||!hasLiveSignalHold(t,line))continue;
        heldDepartures.push({trainId:t.id,lineId:t.lineId,toward:toward(line,t.direction),heldAt:line.stationDistances[t.currentStationIndex].id});
    }
    // Keep other estimates' slot order, but don't show a numeric next-slot
    // guess for a train already held on a live reservation.
    const hideEta=heldDepartures.length?new Set(heldDepartures.map(h=>h.trainId)):undefined;
    const estimates=estimateDepartures(simTime,station.id,relevant,id=>simLines[id],
        {tick:TICK_SECONDS,dwell:BASE_DWELL_TIME,maxSpeed:MAX_TRAIN_SPEED,acceleration:TRAIN_ACCELERATION},hideEta);
    const space=selectedStationOnly?observeAutoDepartureSpace(station,relevant):undefined;
    // Drop only the now-unknown Auto rows after the normal 20-row limit.
    // No change to any other estimate or to the live release itself.
    const upcoming=space?estimates.filter(row=>!space.ids.has(row.trainId)):estimates;
    return {upcoming,...(heldDepartures.length?{heldDepartures}:{}),...(space?{autoDepartureSpace:space.status}:{})};
}
function selectedServiceReady(line:SimLine){
    if(observedQueueRevision!==revision||observedQueueTime!==simTime||
        line.stationDistances.length<2||line.stationDistances.length>500||!Number.isFinite(line.length)||line.length<=0)return undefined;
    if(selectedQueueMemo.has(line))return selectedQueueMemo.get(line);
    selectedQueueMemo.set(line,undefined);
    let checked=0,ready=0;
    // Transfer arrivals can exceed the initial intake cap. Preflight every
    // queue length before reading riders; neither truncation nor zero is an observation.
    for(const {id} of line.stationDistances){
        const queue=stationQueues[id];
        if(!queue||(checked+=queue.length)>MAX_SELECTED_QUEUE_SCAN)return undefined;
    }
    for(const {id} of line.stationDistances)for(const rider of stationQueues[id]){
        if(!(rider.readyAt<=simTime))continue;
        const next=rider.route?.legs[rider.currentLegIndex];
        if(next?.lineId===line.id&&next.fromStationId===id)ready++;
    }
    selectedQueueMemo.set(line,ready);
    return ready;
}
function publishInspector(force=false){
    const {stationId,lineId}=inspectorWatch;
    if(!force&&stationId==null&&lineId==null)return;
    inspector.setTime(simTime);
    const s=stationId==null?null:simStations[stationId],l=lineId==null?null:simLines[lineId];
    const queue=s?stationQueues[s.id]??[]:[];
    let waiting=0,waitingTransfers=0;
    for(const p of queue)if(p.readyAt<=simTime){waiting++;if(p.currentLegIndex>0)waitingTransfers++;}
    const selectedSandboxLine=l&&stationId==null&&!careerClock&&!rushEnabled&&!arlEnabled?l:null;
    const readyForService=selectedSandboxLine?selectedServiceReady(selectedSandboxLine):undefined;
    const packet:InspectorSnapshot={revision,at:simTime,day:Math.floor(simTime/86400)+1,
        station:s?{id:s.id,waiting,waitingTransfers,byLine:inspector.byLine(s.id),recent:inspector.events(s.id),
            ...upcomingAt(s,lineId==null)}:null,
        line:l?{id:l.id,byStation:inspector.byStation(l.id),trains:trains.filter(t=>t.lineId===l.id&&!t.retired).map(t=>({
            id:t.id,toward:toward(l,t.direction),speedKmh:Math.round(t.speed*3.6),state:t.state,load:t.passengers.length,capacity:t.capacity,
            ...(selectedSandboxLine&&t.retiring?{withdrawing:true as const}:{})
        })),...(readyForService===undefined?{}:{readyForService})}:null};
    publishNetworkObservation({type:'INSPECTOR_TELEMETRY',payload:packet});
}
function terminalIndex(train:Train,line:SimLine){
    return train.currentStationIndex===0?0:train.currentStationIndex===line.stationDistances.length-1?1:-1;
}
function recordDeparture(train:Train,line:SimLine,terminal:0|1,slot:number|null){
    const stats=line.service;
    if(stats.last[terminal]>=0){
        stats.spacingSamples++;stats.spacingSum+=simTime-stats.last[terminal];
    }
    stats.last[terminal]=simTime;
    // The scheduled clock can be off phase after a load: e.g. the 120 s
    // slot can first be processed at 124 s. Count only delay beyond that tick.
    const delay=slot===null?0:Math.max(0,Math.floor((simTime-slot*line.interval)/TICK_SECONDS)*TICK_SECONDS);
    // Match the station departure event: some or all passengers may have
    // boarded when the train arrived, not when it actually leaves again.
    stats.recent=[...stats.recent.slice(-5),{at:simTime,stationId:line.stationDistances[train.currentStationIndex].id,
        direction:train.direction,boarded:train.visitBoarded??0,...(slot===null?{}:{scheduledAt:simTime-delay,scheduleDelaySeconds:delay})}];
}

type AutoTerminalYard={
    ends:[number,number];clearance:number;occupied:[boolean,boolean];next:[Train?,Train?];
};
function independentAutoYards(lines:readonly SimLine[],only?:ReadonlySet<SimLine>){
    const yards=new Map<SimLine,AutoTerminalYard>();
    if(careerClock||rushEnabled||arlEnabled)return yards;
    const sharedParents=new Set(lines.map(line=>line.sharedWith));
    for(const line of lines){
        if((only&&!only.has(line))||line.interval!==0||line.sharedWith!==undefined||sharedParents.has(line.id)||line.stationDistances.length<2)continue;
        const first=line.stationDistances[0].distance,last=line.stationDistances.at(-1)!.distance;
        if(!Number.isFinite(last-first)||last<=first)continue;
        yards.set(line,{ends:[first,last],clearance:Math.min(CONSIST_METERS+RUNNING_BUFFER_M,last-first),
            occupied:[false,false],next:[]});
    }
    return yards;
}
function observeAutoYardTrain(t:Train,yard:AutoTerminalYard,terminal:0|1|-1){
    if(terminal!==-1){
        // Terminal dwell is staging, not in-line occupancy. Release at
        // most one staged independent Auto train per outbound direction.
        if(t.dwellTimeRemaining<=TICK_SECONDS&&(!t.retiring||t.passengers.length)){
            const next=yard.next[terminal];
            if(!next||t.dwellTimeRemaining<next.dwellTimeRemaining||
                t.dwellTimeRemaining===next.dwellTimeRemaining&&t.id<next.id)yard.next[terminal]=t;
        }
        return;
    }
    const side=t.direction===1?0:1,progress=(t.distanceAlongLine-yard.ends[side])*t.direction;
    if(progress>=-yard.clearance&&progress<yard.clearance)yard.occupied[side]=true;
}
function canReleaseAutoYard(t:Train,yard:AutoTerminalYard,terminal:0|1){
    return !yard.occupied[terminal]&&yard.next[terminal]===t;
}
// Optional terminal close exchanges never add unbounded queue work on
// a crowded platform or a wave of simultaneous departures.
const AUTO_CLOSE_QUEUE_CAP=2_048,AUTO_CLOSE_TICK_CAP=16_384;
function updateTrains() {
    let optionalQueueReads=0;
    const mainline:RunningTrain[]=[],lines=Object.values(simLines),autoYards=independentAutoYards(lines);
    for(const line of lines)line.runningLimited=0;
    for(const t of trains){
        if(t.retired)continue;
        const l=simLines[t.lineId],yard=autoYards.get(l);
        if(!l||(!yard&&!terminalDispatcher.protected(t.lineId)))continue;
        const terminal=t.state==='dwelling'?terminalIndex(t,l):-1;
        if(yard)observeAutoYardTrain(t,yard,terminal);
        if(terminal!==-1)continue;
        mainline.push({id:t.id,track:l.sharedWith??l.id,direction:t.direction,distance:t.distanceAlongLine});
    }
    const authority=runningAuthorities(mainline,CONSIST_METERS);
    const clearances=terminalDispatcher.dispatch(simTime,TICK_SECONDS,trains,id=>simLines[id]);
    let distanceTraveledThisTick = 0;
    trains.forEach(t => {
        const line = simLines[t.lineId];
        if (!line || line.stationDistances.length < 2) return;
        const yard=autoYards.get(line);
        
        // Handle dwell time
        if (t.state === 'dwelling') {
            t.dwellTimeRemaining -= TICK_SECONDS;
            if(t.dwellTimeRemaining<=0){
                const terminal=terminalIndex(t,line);
                if(terminal!==-1){
                    if(t.retiring&&!t.passengers.length){t.retired=true;return;}
                    let completedSlot:number|null=null;
                    if(terminalDispatcher.protected(line.id)){
                        const clearance=clearances.get(t.id);
                        if(!clearance)return;
                        completedSlot=clearance.slot;
                        if(completedSlot!==null)line.service.slot[terminal]=completedSlot;
                        boardPassengers(t,line,line.stationDistances[t.currentStationIndex].id);
                    }else if(line.interval>0){
                        const slot=scheduledSlot(simTime-TICK_SECONDS,simTime,line.interval);
                        if(slot===null||line.service.slot[terminal]===slot)return;
                        completedSlot=slot;line.service.slot[terminal]=slot;
                        boardPassengers(t,line,line.stationDistances[t.currentStationIndex].id);
                    }else{
                        if(yard&&!canReleaseAutoYard(t,yard,terminal))return;
                        const stop=line.stationDistances[t.currentStationIndex].id;
                        if(t.terminalBoardingDeferred)boardPassengers(t,line,stop);
                        else if(yard&&!t.retiring&&!t.visitDenied&&t.passengers.length<t.capacity){
                            // The arrival exchange and dwell already happened. Fill
                            // spare seats only when this train can actually depart.
                            const queued=stationQueues[stop]?.length??0;
                            if(queued>0&&queued<=AUTO_CLOSE_QUEUE_CAP&&optionalQueueReads+queued<=AUTO_CLOSE_TICK_CAP){
                                optionalQueueReads+=queued;
                                boardPassengers(t,line,stop);
                            }
                        }
                    }
                    t.terminalBoardingDeferred=false;
                    recordDeparture(t,line,terminal,completedSlot);
                }
                const departedStop=line.stationDistances[t.currentStationIndex];
                if(departedStop)inspector.event(departedStop.id,{kind:'departure',at:simTime,trainId:t.id,lineId:line.id,
                    toward:toward(line,t.direction),load:t.passengers.length,boarded:t.visitBoarded??0,alighted:0,denied:t.visitDenied??0});
                t.visitBoarded=0;t.visitDenied=0;t.state='moving';t.currentStationIndex=-1;
            }
            return;
        }

        // Update train position
        const { nextStation, distToNextStation } = getNextStation(t, line);
        const brakingDistance = (t.speed * t.speed) / (2 * TRAIN_ACCELERATION);
        
        let targetSpeed = MAX_TRAIN_SPEED;
        // Apply speed cap incidents
        Object.values(activeIncidents).forEach(inc => {
            if (inc.type === 'speed_cap' && inc.targetId === t.id) {
                targetSpeed = Math.min(targetSpeed, inc.value);
            }
        });

        if (distToNextStation < brakingDistance) {
            t.speed = Math.max(0, t.speed - TRAIN_ACCELERATION * TICK_SECONDS);
        } else {
            t.speed = Math.min(targetSpeed, t.speed + TRAIN_ACCELERATION * TICK_SECONDS);
        }

        if(line.speedSpans.length)t.speed=curveSpeed(t.speed,t.distanceAlongLine,t.direction,line.speedSpans,TICK_SECONDS,TRAIN_ACCELERATION,CONSIST_METERS);
        const limit=authority.get(t.id);
        if(limit){
            const freeSpeed=t.speed;
            t.speed=protectedSpeed(freeSpeed,limit.available,TICK_SECONDS,TRAIN_ACCELERATION);
            if(freeSpeed-t.speed>0.001&&!yard)line.runningLimited=(line.runningLimited??0)+1;
        }
        const distanceMoved = t.speed * TICK_SECONDS;
        const before=t.distanceAlongLine;
        t.distanceAlongLine += distanceMoved * t.direction;
        
        // Check for arrival
        if (distToNextStation <= distanceMoved) {
            handleStationArrival(t, line, nextStation);
        }

        // Handle end of line
        if (t.distanceAlongLine >= line.length) {
            t.distanceAlongLine = line.length;
            t.direction = -1;
        } else if (t.distanceAlongLine <= 0) {
            t.distanceAlongLine = 0;
            t.direction = 1;
        }
        const billedMeters=rushEnabled?distanceMoved:Math.abs(t.distanceAlongLine-before);
        distanceTraveledThisTick+=billedMeters;
        if(!careerClock)account(line.id).movement+=billedMeters/1000*OPEX_PER_TRAIN_KM;
    });
    for(const line of Object.values(simLines)){
        if(line.interval<=0||line.stationDistances.length<2)continue;
        const slot=scheduledSlot(simTime-TICK_SECONDS,simTime,line.interval),shared=terminalDispatcher.protected(line.id);
        if(slot===null&&!shared)continue;
        for(const terminal of [0,1] as const){
            const seen=line.service.slot[terminal];
            if(slot!==null&&seen!==slot)line.service.missed++;
            line.service.dispatch.update(terminal,simTime,slot,seen,shared?terminalDispatcher.heldSlot(line.id,terminal):null);
        }
    }
    totalTrainKm += distanceTraveledThisTick / 1000;
}

function handleStationArrival(train: Train, line: SimLine, stationDist: { id: string | number; distance: number; }) {
    train.speed = 0;
    train.state = 'dwelling';
    train.distanceAlongLine = stationDist.distance;

    const station = simStations[stationDist.id];
    if (!station) return;
    
    // Find index of station on the line for state tracking
    train.currentStationIndex = line.stationDistances.findIndex(sd => sd.id === station.id);
    train.visitBoarded=0;train.visitDenied=0;
    const inboundToward=toward(line,train.direction);
    // At a terminal, board for the next departure, not the arrival direction.
    if (train.currentStationIndex === 0 && train.direction < 0) train.direction = 1;
    if (train.currentStationIndex === line.stationDistances.length - 1 && train.direction > 0) train.direction = -1;

    // Passenger exchange
    // 1. Alighting
    const alightingPassengers: Passenger[] = [];
    train.passengers = train.passengers.filter(p => {
        if (!p.route) return false;
        const leg = p.route.legs[p.currentLegIndex];
        if(leg && leg.toStationId === station.id) {
            alightingPassengers.push(p);
            return false;
        }
        return true;
    });

    inspector.flow(station.id,line.id,0,alightingPassengers.length,0,0,0);
    inspector.event(station.id,{kind:'arrival',at:simTime,trainId:train.id,lineId:line.id,toward:inboundToward,
        load:train.passengers.length,alighted:alightingPassengers.length,boarded:0,denied:0});
    alightingPassengers.forEach(p => {
        p.currentLegIndex++;
        if (p.currentLegIndex >= p.route.legs.length) {
            // Journey complete
            totalPassengerWaitTime += simTime - p.spawnTime;
            completedTrips++;
            totalRidership++;
            if(rushEnabled)rush.arrived++;
            if(arlEnabled)arlScore.arrived++;
            if(p.currentLegIndex>1) transfersDelivered++;
            if(!rushEnabled&&!arlEnabled&&!careerClock){
                const credit=fundArrival(funding,p.currentLegIndex>1);
                funding=credit.funding;budget+=credit.award;
            }
            delete allPassengers[p.id];

            // Update ridership stats
            const originId = p.originStationId;
            const destId = p.destinationStationId;
            dailyStationRidership[originId] = (dailyStationRidership[originId] || 0) + 1;
            dailyStationRidership[destId] = (dailyStationRidership[destId] || 0) + 1;
            p.route.legs.forEach(leg => {
                dailyLineRidership[leg.lineId] = (dailyLineRidership[leg.lineId] || 0) + 1;
            });

            // Sandbox charges the quoted ticket once, on the final arrival.
            // The repeatable Rush scenario keeps its original distance-fare rules.
            const legs=p.route.legs.map(leg=>{
                const stops=simLines[leg.lineId].stationDistances;
                const from=stops.find(stop=>stop.id===leg.fromStationId)?.distance??0;
                const to=stops.find(stop=>stop.id===leg.toStationId)?.distance??0;
                return {lineId:leg.lineId,meters:Math.abs(to-from)};
            });
            const fare=careerClock?careerFareCents(p.quotedFareCents??CAREER_RULES.fareCents)/100:p.quotedFareCents!==undefined?p.quotedFareCents/100:
                legs.reduce((sum,leg)=>sum+leg.meters,0)/1000*FARE_PER_KM;
            const counted=new Set<number|string>();
            for(const {lineId,amount} of ticketShares(fare,legs)){
                const service=account(lineId);
                service.revenue+=amount;
                if(!counted.has(lineId))service.paidTrips++;
                counted.add(lineId);
            }
            const support=careerClock||rushEnabled||arlEnabled?0:SANDBOX_SERVICE_PAYMENT;
            if(support)for(const {lineId,amount} of ticketShares(support,legs))account(lineId).support+=amount;
            totalRevenue+=fare+support;
            fareReceipts+=fare;
            servicePayments+=support;
            budget=careerClock?postCareerCash(budget,Math.round(fare*100)):budget+fare+support;

        } else {
            // Walking riders retain their identity but cannot board or count
            // as platform waiting until they reach the next platform.
            const next=p.route.legs[p.currentLegIndex];
            p.readyAt=simTime+next.transferTime;
            stationQueues[next.fromStationId].push(p);
        }
    });
    
    // Withdraw only after delivering everyone, at a terminal. Never strand a rider.
    if (train.retiring && !train.passengers.length &&
        (train.currentStationIndex === 0 || train.currentStationIndex === line.stationDistances.length - 1)) {
        train.retired = true;
        return;
    }

    train.terminalBoardingDeferred=(line.interval>0||terminalDispatcher.protected(line.id))&&terminalIndex(train,line)!==-1;
    const boardingPassengers=train.terminalBoardingDeferred?0:boardPassengers(train,line,station.id);

    // Calculate dwell time
    let dwellTime = BASE_DWELL_TIME + (alightingPassengers.length + boardingPassengers) * 0.2;
     Object.values(activeIncidents).forEach(inc => {
        if (inc.type === 'extra_dwell' && inc.targetId === station.id) {
            dwellTime += inc.value;
        }
    });
    train.dwellTimeRemaining = dwellTime;
}


function boardPassengers(train:Train,line:SimLine,stationId:number|string) {
    let boardingPassengers=0,denied=0,transfersBoarded=0,transferWaitSeconds=0;
    const queue = stationQueues[stationId];
    if (queue?.length && !train.retiring) {
        const downstream=new Set(line.stationDistances.filter(s=>(s.distance-train.distanceAlongLine)*train.direction>0).map(s=>s.id));
        stationQueues[stationId] = queue.filter(p => {
            if (p.readyAt>simTime) return true;
            const leg = p.route?.legs[p.currentLegIndex];
            if (leg && leg.lineId === train.lineId && downstream.has(leg.toStationId)) {
                if(train.passengers.length>=train.capacity){denied++;return true;}
                if(p.currentLegIndex>0){transfersBoarded++;transferWaitSeconds+=Math.max(0,simTime-p.readyAt);}
                train.passengers.push(p);
                boardingPassengers++;
                line.service.waitSum+=simTime-p.readyAt;
                line.service.waitSamples++;
                return false; // Remove from queue
            }
            return true;
        });
    }

    inspector.flow(stationId,line.id,boardingPassengers,0,denied,transfersBoarded,transferWaitSeconds);
    train.visitBoarded=(train.visitBoarded??0)+boardingPassengers;train.visitDenied=(train.visitDenied??0)+denied;
    return boardingPassengers;
}

// --- PASSENGER & ROUTING ---
function sampleDemandPoint() {
    const target = Math.random() * TOTAL_DEMAND;
    let low = 0, high = demandCumulative.length - 1;
    while (low < high) {
        const mid = (low + high) >>> 1;
        if (demandCumulative[mid] > target) high = mid;
        else low = mid + 1;
    }
    return DEMAND_GRID!.features[low];
}

function spawnArl(){
    if(!arlReplay||simTime<=ARL_START||arlScore.done)return;
    for(const cohort of arlReplay.advanceTo(simTime-TICK_SECONDS))for(const observed of cohort.trips){
        arlScore.released++;
        const originId=historicalStationId(observed.origin),destId=historicalStationId(observed.destination);
        const itinerary=simStations[originId]&&simStations[destId]?findRoute(originId,destId):null;
        if(!itinerary?.legs.length){arlScore.unserved++;continue;}
        const rider:Passenger={id:nextPassengerId++,originStationId:originId,destinationStationId:destId,
            route:itinerary,currentLegIndex:0,spawnTime:simTime,readyAt:simTime,quotedFareCents:DEFAULT_FARE_CENTS};
        allPassengers[rider.id]=rider;
        stationQueues[originId].push(rider);
    }
}
function spawnRush(){
    if(simTime<RUSH_START||simTime>RUSH_DEMAND_END||rush.done)return;
    for(let i=0;i<4;i++){
        const {from,to,salt}=tripFor(rushIndex++);
        let origin=findNearestRushServedStation(from),destination=findNearestRushServedStation(to);
        let route=origin&&destination?findRoute(origin.id,destination.id):null;
        let access=origin&&destination?(turfDistance(from,origin.coords)+turfDistance(to,destination.coords))/WALK_SPEED_MPS:Infinity;
        // Keep any canonical result, including a same-stop walk. Only a missing
        // route may try the existing bounded walk-to-station search.
        if(route===null&&origin&&destination){
            // Rush reuses fixed pins. Cache the bounded search, even when none connect.
            const key=JSON.stringify([from,to]);
            let fallback=rushFallbackCache.get(key);
            if(fallback===undefined){
                fallback=accessibleRail(from,to);
                if(rushFallbackCache.size<RUSH_COHORT)rushFallbackCache.set(key,fallback);
            }
            if(fallback){
                origin=simStations[fallback.origin];destination=simStations[fallback.destination];
                route=fallback.route;access=fallback.walkIn+fallback.walkOut;
            }
        }
        const mode=chooseMode(turfDistance(from,to),access,route,salt);
        rush[mode]++;
        if(mode!=='rail'||!origin||!destination||!route?.legs.length)continue;
        const passenger:Passenger={id:nextPassengerId++,originStationId:origin.id,destinationStationId:destination.id,route,
            currentLegIndex:0,spawnTime:simTime,readyAt:simTime};
        allPassengers[passenger.id]=passenger;
        stationQueues[origin.id].push(passenger);
    }
}
// The packaged commute sample repeatedly uses the same tract centres. Their
// exact nearest served stops and directional walk bounds depend on the network
// and ground pack, not on fleet, departure interval, fare or simulation clock.
type NycTractAccess={x:number;y:number;nearby:AccessStop[];directions:[AccessStop[]?,AccessStop[]?]};
const nycAccessCache=new Map<number,NycTractAccess>();
let cachedNycGround:typeof nycGround;
function nycStationAccess(coords:number[],tract:number,egress:boolean){
    const ground=nycGround;
    if(cachedNycGround!==ground){nycAccessCache.clear();cachedNycGround=ground;}
    if(!ground)return undefined;
    let cached=nycAccessCache.get(tract);
    if(!cached||cached.x!==coords[0]||cached.y!==coords[1]){
        // The verified ground pack has at most 500 tracts. A defensive cap
        // also prevents unexpected coordinates/indices from growing storage.
        if(!cached&&nycAccessCache.size>=500)nycAccessCache.clear();
        cached={x:coords[0],y:coords[1],nearby:nearbyServedStops(coords),directions:[]};
        nycAccessCache.set(tract,cached);
    }
    return cached.directions[egress?1:0]??=cached.nearby.flatMap(stop=>{
        const meters=ground.access(tract,simStations[stop.id].coords,egress)??stop.meters;
        return Number.isFinite(meters)&&meters<=MAX_ACCESS_METERS?[{id:stop.id,meters}]:[];
    });
}
function queryNycCohort(q:{coords?:number[];homeId?:string;workId?:string;reverse?:boolean;request?:number}){
    if(!nycEnabled||!nycDemand){self.postMessage({type:'NYC_COHORT_RESULT',payload:{request:q.request,cohort:null}});return;}
    const current=Math.floor(simTime/3600)%24;
    const hour=q.reverse===undefined?current:q.reverse===(current>=12)?current:q.reverse?17:7;
    const result=inspectNycCohort(nycDemand,{coords:q.coords,homeId:q.homeId,workId:q.workId,hour,
        fareCents:careerClock?CAREER_RULES.fareCents:sandboxFare},{
        distance:turfDistance,ground:(a,b)=>nycGround?.between(a,b),
        rail:({origin,destination})=>accessibleRail(origin.coords,destination.coords,simTime,
            nycStationAccess(origin.coords,origin.index,false),nycStationAccess(destination.coords,destination.index,true))
    });
    if(result.state!=='ready'){self.postMessage({type:'NYC_COHORT_RESULT',payload:{request:q.request,cohort:null}});return;}
    const {pair,works,model,sampled,trip,ground}=result;
    self.postMessage({type:'NYC_COHORT_RESULT',payload:{request:q.request,revision,plannedAt:simTime,cohort:{
        home:pair.home,works,work:pair.work,jobs:pair.jobs,year:pair.year,reverse:pair.reverse,
        origin:pair.origin.coords,destination:pair.destination.coords,modeled:model,sampled,
        walkMeters:ground?.walkMeters,driveMeters:ground?.driveMeters,driveSeconds:ground?.driveSeconds,
        railSeconds:trip?trip.walkIn+trip.route.totalTime+trip.walkOut:undefined,railLegs:trip?.route.legs.length
    }}});
}
function spawnNycPassengers(hour:number){
    if(!nycDemand)return;
    const expected=nycTripIntake(hour,TICK_SECONDS,nycDemand.total);
    const count=Math.floor(expected)+Number(Math.random()<expected%1);
    for(let i=0;i<count;i++){
        const [from,to,toll,origin,destination]=nycDemand.draw(Math.random(),hour);
        const distance=turfDistance(from,to);
        if(distance<50)continue;
        const trip=accessibleRail(from,to,simTime-TICK_SECONDS,nycStationAccess(from,origin,false),nycStationAccess(to,destination,true));
        const salt=Math.random(),access=trip?trip.walkIn+trip.walkOut:Infinity;
        const selectedFare=careerClock?CAREER_RULES.fareCents:sandboxFare;
        const route=trip?.route??null;
        const assumptions={...nycGround?.between(origin,destination),extraCarSeconds:660,extraCarDollars:toll};
        const mode=sandboxMode(distance,access,route,salt,hour,selectedFare,assumptions);
        if(!careerClock){
            fareComparison.samples++;
            // No rail route means every fare loses, but this trip still belongs in the comparison.
            if(route?.legs.length)for(const {cents} of FARE_PLANS){
                const choice=cents===selectedFare?mode:sandboxMode(distance,access,route,salt,hour,cents,assumptions);
                if(choice==='rail')fareComparison.rail[cents]++;
            }
        }
        if('recordMode' in nycDemand&&typeof nycDemand.recordMode==='function')nycDemand.recordMode(origin,destination,hour,mode);
        sandboxModes[mode]++;
        if(mode!=='rail'||!trip||stationQueues[trip.origin].length>=1500)continue;
        const rider:Passenger={id:nextPassengerId++,originStationId:trip.origin,destinationStationId:trip.destination,
            route:trip.route,currentLegIndex:0,spawnTime:simTime,readyAt:simTime+trip.walkIn+(trip.route.homeWait??0),quotedFareCents:selectedFare};
        allPassengers[rider.id]=rider;stationQueues[trip.origin].push(rider);
    }
}
function spawnPassengers(hour:number){
    if(nycEnabled){spawnNycPassengers(hour);return;}
    if(!DEMAND_GRID)return;
    const passengersToSpawn=Math.min(84,Math.round((TOTAL_DEMAND/86400)*TICK_SECONDS*HOURLY_MULTIPLIERS[hour]*50));
    for(let i=0;i<passengersToSpawn;i++){
        const cover=Math.random()<LOCAL_TRIP_SHARE;
        const building=places&&cover?sampleBuildingTrip(placedAccess,Math.random):null;
        const local=places?building?[building.from,building.to]:null:
            localCatchments.length>=2&&cover?sampleCatchmentTrip(localCatchments,Math.random):null;
        let from:number[],to:number[];
        if(local){
            [from,to]=local;
        }else if(places){
            from=sampleDemandPoint().geometry.coordinates;
            to=places.destinations[Math.floor(Math.random()*places.destinations.length)].slice(0,2) as [number,number];
        }else{
            from=sampleDemandPoint().geometry.coordinates;to=sampleDemandPoint().geometry.coordinates;
            // The regional sample still includes short errands and pre-existing stylized corridors.
            const tripType=Math.random();
            if(tripType<.14){
                const angle=Math.random()*Math.PI*2, radius=.0012+Math.random()*.0019;
                to=[from[0]+Math.cos(angle)*radius,from[1]+Math.sin(angle)*radius];
            }else if(tripType<.60){
                const pair=DISTRICT_LINKS[Math.floor(Math.random()*DISTRICT_LINKS.length)];
                const reverse=Math.random()<.5;
                const jitter=(c:number[])=>[c[0]+(Math.random()-.5)*.003,c[1]+(Math.random()-.5)*.003];
                from=jitter(pair[reverse?1:0]);to=jitter(pair[reverse?0:1]);
            }
        }
        const distance=turfDistance(from,to);
        if(distance<50)continue;
        const trip=building?accessibleRail(from,to,simTime-TICK_SECONDS,
            [{id:building.fromId,meters:building.walkIn}],[{id:building.toId,meters:building.walkOut}]):
            places?null:accessibleRail(from,to,simTime-TICK_SECONDS);
        const salt=Math.random();
        const access=trip?trip.walkIn+trip.walkOut:Infinity;
        let mode:keyof ModeCounts='walk';
        fareComparison.samples++;
        for(const {cents} of FARE_PLANS){
            const choice=sandboxMode(distance,access,trip?.route??null,salt,hour,cents);
            if(choice==='rail')fareComparison.rail[cents]++;
            if(cents===sandboxFare)mode=choice;
        }
        if(careerClock)mode=sandboxMode(distance,access,trip?.route??null,salt,hour,CAREER_RULES.fareCents);
        sandboxModes[mode]++;
        if(local){catchmentAttempts++;if(mode==='rail')catchmentRail++;}
        if(mode!=='rail'||!trip||stationQueues[trip.origin].length>=1500)continue;
        const passenger:Passenger={id:nextPassengerId++,originStationId:trip.origin,destinationStationId:trip.destination,
            route:trip.route,currentLegIndex:0,spawnTime:simTime,readyAt:simTime+trip.walkIn+(trip.route.homeWait??0),quotedFareCents:careerClock?CAREER_RULES.fareCents:sandboxFare};
        allPassengers[passenger.id]=passenger;
        stationQueues[trip.origin].push(passenger);
    }
}
const ACCESS_STOPS_PER_PIN=4;
const MAX_MAPPED_STATION_CHECKS=16;
function nearbyServedStops(coords:number[],limit=ACCESS_STOPS_PER_PIN):AccessStop[]{
    const candidates:AccessStop[]=[];
    for(const station of Object.values(simStations)){
        if(![...station.lines].some(id=>simLines[id]?.stationDistances.length>=2))continue;
        const meters=turfDistance(coords,station.coords);
        if(meters<=MAX_ACCESS_METERS)candidates.push({id:station.id,meters});
    }
    return candidates.sort((a,b)=>a.meters-b.meters).slice(0,limit);
}

// Snapshot immutable game-clock forecasts once per simulated minute, rather
// than projecting thousands of ticks for every commuter. Topology, service and
// restored-clock edits invalidate the snapshot immediately.
function scheduledProfileJourney(a:number|string,b:number|string,ready:number,lastTick:number,manual=false):Itinerary|null{
    if(rushEnabled||arlEnabled)return findRoute(a,b,ready,lastTick);
    if(!timedProfile||lastTick<timedProfile.base||lastTick-timedProfile.base>=60){
        const lines=Object.values(simLines);
        const projected=lines.filter(l=>l.interval>0&&!terminalDispatcher.protected(l.id)&&l.stationDistances.length>=2);
        const eligible=new Set(projected.map(l=>l.id));
        const table=indexTimetable(forecastRuns(projected,trains,lastTick,TICK_SECONDS,lastTick+3*3600));
        // The nominal router skips unserved and zero-length lines. If every
        // other line is covered, no nominal itinerary can add an eligible
        // connection; it would be discarded even if the timetable is empty.
        const needsNominalFallback=lines.some(l=>l.stationDistances.length>=2&&!(l.length<=0)&&!eligible.has(l.id));
        timedProfile={base:lastTick,eligible,needsNominalFallback,table,cache:new Map()};
    }
    const {table,cache,eligible,needsNominalFallback}=timedProfile;
    // Keep the exact forecast refresh phase, even when the first query of a
    // window proves impossible. The bound covers all real and nominal patterns.
    const possible=withinTransferBudget(a,b);
    if(!eligible.size)return possible?findRoute(a,b,ready,lastTick):null;
    const key=JSON.stringify([a,b,ready]);
    if(!cache.has(key)){
        if(cache.size>=4096)cache.clear();
        // Build once, only for a current manual Journey with a physically
        // possible pair that would otherwise enter the finite solver.
        let finitePossible=possible;
        if(finitePossible&&manual&&a!==b){
            if(timedProfile.manualComponents===undefined)timedProfile.manualComponents=forecastCallComponents(table,stationTransfers);
            const components=timedProfile.manualComponents;
            if(components)finitePossible=components.has(a)&&components.get(a)===components.get(b);
        }
        cache.set(key,finitePossible?chooseTimetableJourney(a,b,ready,table,MAX_TRANSFERS,stationTransfers):null);
    }
    const timed=cache.get(key)??null;
    if(!needsNominalFallback||!possible)return timed;
    const fallback=findRoute(a,b,ready,lastTick);
    // Don't invent an available train from nominal headways when all legs in
    // the fallback are covered by the finite-fleet projection.
    if(!fallback||fallback.legs.every(l=>eligible.has(l.lineId)))return timed;
    if(!timed)return fallback;
    const score=(r:Itinerary)=>r.rideTime+1.37*r.waitTime+1.39*r.transferTime+.4*(r.homeWait??0);
    return score(timed)<=score(fallback)?timed:fallback;
}
function accessibleRail(from:number[],to:number[],lastTick=simTime,access?:AccessStop[],egress?:AccessStop[],
    search=findAccessibleJourney,manual=false){
    const withClock=!rushEnabled&&Object.values(simLines).some(line=>line.interval>0);
    return search(access??nearbyServedStops(from),egress??nearbyServedStops(to),(a,b,walkIn)=>{
        if(!withClock)return findRoute(a,b);
        const ready=lastTick+Math.max(1,Math.ceil((simTime+walkIn-lastTick)/TICK_SECONDS))*TICK_SECONDS;
        const route=scheduledProfileJourney(a,b,ready,lastTick,manual);
        const alignment=ready-simTime-walkIn;
        if(!route||alignment<=0||!route.legs.length)return route;
        return {...route,totalTime:route.totalTime+alignment,waitTime:route.waitTime+alignment,
            legs:route.legs.map((leg,i)=>i===0?{...leg,waitTime:leg.waitTime+alignment}:leg)};
    });
}

function servicesForClock(){
    if(clockServicesTime===simTime)return clockServices;
    clockServicesTime=simTime;
    clockServices.clear();
    const ready=new Map<string|number,[boolean,boolean]>();
    for(const train of trains){
        if(train.retiring||train.retired||train.state!=='dwelling'||train.dwellTimeRemaining>TICK_SECONDS)continue;
        const line=simLines[train.lineId];if(!line?.interval||terminalDispatcher.protected(line.id))continue;
        // On a shared track the other train's clearance isn't known yet. Keep
        // the headway estimate, not a guaranteed scheduled boarding instant.
        const terminal=terminalIndex(train,line);if(terminal===-1)continue;
        const sides=ready.get(line.id)??[false,false];
        sides[terminal]=true;ready.set(line.id,sides);
    }
    for(const line of Object.values(simLines)){
        clockServices.set(line.id,{...line,terminalReady:ready.get(line.id)??[false,false]});
    }
    return clockServices;
}

function findRoute(originId:string|number,destId:string|number,ready?:number,lastTick=simTime):Itinerary|null {
    const key=JSON.stringify(ready===undefined?[originId,destId]:[originId,destId,ready,lastTick]);
    if(journeyCache.has(key))return journeyCache.get(key)??null;
    const clockLines=ready===undefined?null:servicesForClock();
    const byStop=(id:string|number)=>[...simStations[id].lines].map(line=>clockLines?.get(line)??simLines[line]);
    const route=ready===undefined?findFastestJourney(originId,destId,byStop,MAX_TRANSFERS,stationTransfers):
        findClockJourney(originId,destId,byStop,{ready,lastTick,tick:TICK_SECONDS},MAX_TRANSFERS,stationTransfers);
    if(journeyCache.size>=4096)journeyCache.clear();
    journeyCache.set(key,route);
    return route;
}

// --- ECONOMICS & INCIDENTS ---

function updateEconomics() {
    if(careerClock){
        const counts=new Map<string,number>();
        for(const train of trains){const id=String(train.lineId);counts.set(id,(counts.get(id)??0)+1);}
        const units=Object.values(simLines).map(l=>({id:String(l.id),active:counts.get(String(l.id))??0,
            physicalMeters:l.sharedWith===undefined?Math.round(l.length):0}));
        const posted=settleCareer(careerClock,simTime,units,Object.keys(simStations).length);
        careerClock=posted.clock;stationOverhead+=posted.stationCents/100;
        for(const [id,v] of posted.trainCents)account(id).crew+=v/100;
        for(const [id,v] of posted.trackCents)account(id).movement+=v/100;
        const spend=posted.totalCents/100;totalOpex+=spend;operatingSpend+=spend;budget=postCareerCash(budget,-posted.totalCents);
    }else{
    const stationTick=Object.keys(simStations).length*OPEX_PER_STATION_HOUR/3600*TICK_SECONDS;
    const crewTick=TRAIN_CREW_PER_HOUR/3600*TICK_SECONDS;
    stationOverhead+=stationTick;
    for(const train of trains)account(train.lineId).crew+=crewTick;
    const opexThisTick=(totalTrainKm*OPEX_PER_TRAIN_KM)+stationTick+trains.length*crewTick;
    totalOpex += opexThisTick;
    operatingSpend += opexThisTick;
    budget -= opexThisTick;
    }
    totalTrainKm = 0; // Reset for next tick calculation

    if (Math.floor(simTime / 3600) > Math.floor((simTime - TICK_SECONDS) / 3600)) {
        cashflowPerHour = totalRevenue - totalOpex;
        totalOpex = 0;
        totalRevenue = 0;
    }
}

function checkForIncidents() {
    const kmSinceLastIncident = totalTrainKm - lastIncidentKm;
    if (kmSinceLastIncident > 10000) {
        if (Math.random() < INCIDENT_RATE_PER_10K_KM) {
            generateIncident();
        }
        lastIncidentKm = totalTrainKm;
    }
    // Expire old incidents
    Object.keys(activeIncidents).forEach(id => {
        if (activeIncidents[id].expiresAt < simTime) {
            self.postMessage({ type: 'INCIDENT_EVENT', payload: { id, active: false } });
            delete activeIncidents[id];
        }
    });
}

function generateIncident() {
    if (trains.length === 0 && Object.keys(simStations).length === 0) return;
    
    const id = nextIncidentId++;
    const duration = 300 + Math.random() * 600; // 5-15 minutes
    
    let incident: Incident;
    if (Math.random() > 0.5 && trains.length > 0) { // Speed cap
        const targetTrain = trains[Math.floor(Math.random() * trains.length)];
        const speedCap = 8 + Math.random() * 5; // ~30-50 km/h
        incident = { id, type: 'speed_cap', targetId: targetTrain.id, value: speedCap,
            message: `Signal failure near Train ${targetTrain.id}, speed capped at ${Math.round(speedCap * 3.6)} km/h.`,
            expiresAt: simTime + duration,
        };
    } else if (Object.keys(simStations).length > 0) { // Extra dwell
        const stationIds = Object.keys(simStations);
        const targetStation = simStations[stationIds[Math.floor(Math.random() * stationIds.length)]];
        const extraDwell = 30 + Math.random() * 60;
         incident = { id, type: 'extra_dwell', targetId: targetStation.id, value: extraDwell,
            message: `Mechanical issue at ${targetStation.name}, causing ${Math.round(extraDwell)}s delays.`,
            expiresAt: simTime + duration,
        };
    } else { return; }

    activeIncidents[id] = incident;
    self.postMessage({ type: 'INCIDENT_EVENT', payload: { id, active: true, message: incident.message } });
}


// --- JOURNEY PLANNER & ANALYTICS ---

const EXTRA_MANUAL_RAIL_PAIRS=2;
function extraManualRailPairs(from:readonly AccessStop[],to:readonly AccessStop[],
    originalFrom:ReadonlySet<AccessStop['id']>,originalTo:ReadonlySet<AccessStop['id']>,possible:typeof withinTransferBudget){
    const pairs:[AccessStop,AccessStop][]=[];
    for(const a of from)for(const b of to){
        if(a.id!==b.id&&!(originalFrom.has(a.id)&&originalTo.has(b.id)))pairs.push([a,b]);
    }
    // Time is proportional to mapped access/egress meters. Stable sorting
    // keeps original station rank (origin, then destination) for exact ties.
    pairs.sort(([a,b],[c,d])=>(a.meters+b.meters)-(c.meters+d.meters));
    const selected=new Map<AccessStop['id'],Set<AccessStop['id']>>();
    let count=0,limited=false;
    for(const [a,b] of pairs){
        if(!possible(a.id,b.id))continue;
        // One pair can run both the timetable and the nominal scheduler.
        if(count===EXTRA_MANUAL_RAIL_PAIRS){limited=true;break;}
        const destinations=selected.get(a.id)??new Set<AccessStop['id']>();
        destinations.add(b.id);selected.set(a.id,destinations);count++;
    }
    return {selected,limited};
}

function handlePlanJourney(originCoords:number[],destCoords:number[],request:number,graph:WalkGraph|null,stamp:{dispatchRevision?:number}) {
    const reply=(result:Record<string,unknown>)=>self.postMessage({type:'JOURNEY_PLAN_RESULT',payload:{request,...stamp,plannedAt:simTime,...result}});
    const gather=(point:number[],reverse:boolean)=>{
        // Bound manual mapped searches to two batches and at most sixteen
        // checks per pin. The extra candidate detects an unsearched tail.
        // Generated riders still use the standard four-candidate lookup.
        const candidates=nearbyServedStops(point,graph?MAX_MAPPED_STATION_CHECKS+1:ACCESS_STOPS_PER_PIN);
        const routes=new Map<string|number,WalkJourney>(),stops:AccessStop[]=[];
        const limit=Math.min(candidates.length,graph?MAX_MAPPED_STATION_CHECKS:ACCESS_STOPS_PER_PIN);
        let checked=0;
        const accept=(through:number)=>{
            const end=Math.min(through,limit);
            if(end<=checked)return;
            const batch=candidates.slice(checked,end);
            checked=end;
            const walks=graph?.plan(point,batch.map(stop=>simStations[stop.id].coords),reverse,MAX_ACCESS_METERS);
            for(const [i,stop] of batch.entries()){
                const walk:WalkJourney=stop.meters<1?{state:'routed',meters:0,coords:[]}
                    :walks?.[i]??{state:'uncovered',meters:stop.meters,coords:[]};
                if(walk.state==='disconnected'||(walk.state==='routed'&&walk.meters>MAX_ACCESS_METERS))continue;
                routes.set(stop.id,walk);
                stops.push({...stop,meters:walk.state==='routed'?walk.meters:stop.meters});
            }
        };
        accept(ACCESS_STOPS_PER_PIN);
        if(graph&&stops.length<ACCESS_STOPS_PER_PIN)accept(limit);
        const mapped=(stop:AccessStop)=>routes.get(stop.id)?.state==='routed';
        return {
            stops:stops.slice(0,ACCESS_STOPS_PER_PIN),routes,
            hasExtra:checked<limit||stops.length>ACCESS_STOPS_PER_PIN,
            canUseMapped:checked<limit||stops.some(mapped),
            limited:stops.length<ACCESS_STOPS_PER_PIN&&candidates.length>limit,
            hasUncheckedTail:candidates.length>limit,
            wider(){accept(limit);return stops.filter(mapped);},
        };
    };
    const access=gather(originCoords,false),egress=gather(destCoords,true);
    const ordinaryManual=!!graph&&Number.isSafeInteger(request)&&request>0&&stamp.dispatchRevision!==undefined&&
        !careerClock&&!rushEnabled&&!arlEnabled;
    let trip=accessibleRail(originCoords,destCoords,simTime,access.stops,egress.stops,findAccessibleJourney,ordinaryManual);
    // A closer station with a valid walk can still serve an isolated line.
    // Widen only a failed ordinary manual Journey (cohort requests are negative),
    // reusing the same walk budget and never inferring new access off the graph.
    const widened=!trip&&ordinaryManual&&(access.hasExtra||egress.hasExtra)&&access.canUseMapped&&egress.canUseMapped;
    let pairLimited=false;
    if(widened){
        const fromSeen=new Set(access.stops.map(stop=>stop.id)),toSeen=new Set(egress.stops.map(stop=>stop.id));
        const from=access.wider(),to=egress.wider();
        const {selected,limited}=extraManualRailPairs(from,to,fromSeen,toSeen,withinTransferBudget);
        pairLimited=limited;
        if(selected.size)trip=accessibleRail(originCoords,destCoords,simTime,from,to,(from,to,routeFor)=>
            findAccessibleJourney(from,to,(a,b,walkIn)=>selected.get(a)?.has(b)?routeFor(a,b,walkIn):null),ordinaryManual);
    }
    if(!trip){
        const reason=pairLimited?
            'No rail trip found in the limited station search. Try moving a pin closer to a served station.':
            access.limited||egress.limited||widened&&(access.hasUncheckedTail||egress.hasUncheckedTail)?
                `No rail trip found among the closest ${MAX_MAPPED_STATION_CHECKS} stations checked per pin. Other nearby stations were not checked. Try moving a pin closer to one of them.`:
                'No connected rail trip within walking range. Pick points closer to served stations or connect the lines.';
        reply({reason});
        return;
    }
    const {route}=trip;
    // Finite means every leg actually came from a modeled finite train. The
    // fallback may still offer one nominal planned terminal slot, but that
    // does not make the rest of the itinerary timetable-backed.
    const finite=route.timetableCandidates!==undefined&&route.legs.every(l=>l.forecastBoarding!==undefined);
    const types=new Set(route.legs.map(l=>simLines[l.lineId]?.interval>0?
        terminalDispatcher.protected(l.lineId)?'shared timetable estimate':'independent timetable estimate':'frequency estimate'));
    const checkMixedSlot=!finite&&types.size>1&&!rushEnabled&&!arlEnabled;
    reply({
        timingSource:finite?'finite-timetable':types.size>1?'mixed-estimate':'nominal-estimate',
        walkAccess:[access.routes.get(trip.origin),egress.routes.get(trip.destination)],
        walkToStationTime:trip.walkIn,
        walkFromStationTime:trip.walkOut,
        route:{...route,legs:route.legs.map(leg=>{
            const {coords}=simLines[leg.lineId];
            const path=coords.slice(Math.min(leg.fromIndex,leg.toIndex),Math.max(leg.fromIndex,leg.toIndex)+1);
            if(leg.fromIndex>leg.toIndex)path.reverse();
            // A train ready now may have left before a later nominal slot is
            // reached. Keep fallback routing and costs, but don't show that
            // clock time unless this ride also has a modeled boarding call.
            if(checkMixedSlot&&leg.scheduledBoarding!==undefined&&
                (!timedProfile||!hasForecastBoarding(timedProfile.table,leg,leg.scheduledBoarding)))
                return {...leg,scheduledBoarding:undefined,coords:path};
            return {...leg,coords:path};
        })}
    });
}

function handleGetDemandDetails(coords: number[],sampleCoords?:number[],request?:number) {
    const stationIds = Object.keys(simStations);
    const nearbyStations = stationIds
        .map(id => ({ station: simStations[id], distance: turfDistance(coords, simStations[id].coords) }))
        .filter(s => s.distance < 2000)
        .sort((a,b) => a.distance - b.distance)
        .slice(0, 5)
        .map(s => ({ id: s.station.id, name: s.station.name, distance: s.distance }));
    
    const samples=DEMAND_GRID?.features;
    // A rendered bubble names a specific sample, even near another plotted point.
    const chosen=sampleCoords?samples?.find(f=>f.geometry.coordinates[0]===sampleCoords[0]&&
        f.geometry.coordinates[1]===sampleCoords[1]):undefined;
    const point=chosen??samples?.find(f=>turfDistance(f.geometry.coordinates,sampleCoords??coords)<25);
    const weight = Number(point?.properties.demand ?? 0);
    let nearestRoad='',nearestDistance=Infinity;
    for(const [name,path] of places?.roads??[]){
        for(const p of path){
            const d=turfDistance(coords,p);
            if(d<nearestDistance){nearestDistance=d;nearestRoad=name;}
        }
    }
    if(nearestDistance>180)nearestRoad='';
    // Share of attempted trip starts from the same hourly model used by spawnPassengers.
    const hourlyDistribution = Array.from({ length: 12 }, (_, i) =>
        Math.round(weight * (50 / 24) * (HOURLY_MULTIPLIERS[2 * i] + HOURLY_MULTIPLIERS[2 * i + 1]))
    );

    self.postMessage({type:'DEMAND_DETAILS_RESULT',payload:{nearbyStations,hourlyDistribution,district:districtAt(coords),nearestRoad,
        ...(request===undefined?{}:{request,revision})}});
}


// --- UTILITY FUNCTIONS ---
function findNearestRushServedStation(coords: number[]): SimStation | null {
    let closestStation: SimStation | null = null;
    let minDistance = Infinity;
    Object.values(simStations).forEach(station => {
        // A bare platform or a one-stop line cannot replace usable rail access.
        if (![...station.lines].some(id => (simLines[id]?.stationDistances.length ?? 0) >= 2)) return;
        const dist = turfDistance(coords, station.coords);
        if (dist < minDistance) {
            minDistance = dist;
            closestStation = station;
        }
    });
    return closestStation;
}

function getNextStation(train: Train, line: SimLine) {
    const nextStation=line.stationDistances[nextTrackStopIndex(line.stationDistances,train.distanceAlongLine,train.direction)];
    return {nextStation,distToNextStation:nextStation?
        Math.abs(nextStation.distance-train.distanceAlongLine):Infinity};
}

})();
