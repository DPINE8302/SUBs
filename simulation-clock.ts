// The physics clock never changes with playback speed. Only timer cadence does.
export const SIMULATION_STEP_SECONDS=12;
export const NORMAL_TICK_MS=100;
export const PLAYBACK_SPEEDS=[1,2,4] as const;
export type PlaybackSpeed=(typeof PLAYBACK_SPEEDS)[number];
export function playbackSpeed(value:unknown):PlaybackSpeed {
    return value===2||value===4?value:1;
}
export function playbackInterval(speed:PlaybackSpeed) {
    return NORMAL_TICK_MS/speed;
}
export function gameMinutesPerRealSecond(speed:PlaybackSpeed){
    return SIMULATION_STEP_SECONDS*1000/playbackInterval(speed)/60;
}
