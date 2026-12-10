export const DEFAULT_FLEET = 4;
export const MAX_FLEET = 8;
export const TRAIN_CREW_PER_HOUR = 125;
export const SERVICE_SPEED = 22.22;
export const SERVICE_DWELL = 20;

export function fleetSize(value: unknown) {
    return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_FLEET
        ? value : DEFAULT_FLEET;
}

// Nominal round-trip spacing: no acceleration, congestion, turn time or signal delays.
export function estimatedHeadway(lengthMeters: number, stops: number, count: number) {
    if (lengthMeters <= 0 || stops < 2) return 0;
    return (2 * lengthMeters / SERVICE_SPEED + 2 * (stops - 1) * SERVICE_DWELL) / fleetSize(count);
}
