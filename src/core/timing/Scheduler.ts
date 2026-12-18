export type CancelTimer = () => void;

export interface Scheduler {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): CancelTimer;
}

export const systemScheduler: Scheduler = {
  now: () => Date.now(),
  setTimeout(callback, delayMs) {
    const handle = setTimeout(callback, delayMs);
    return () => clearTimeout(handle);
  },
};
