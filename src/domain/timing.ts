export const TIMING = {
  ringMs: 20_000,
  searchMs: 45_000,
  extensionMs: 20_000,
  wrapUpMs: 10_000,
};

const addMs = (date: Date, ms: number) => new Date(date.getTime() + ms);

export const searchDeadline = (receivedAt: Date) => addMs(receivedAt, TIMING.searchMs);

export const ringExpiry = (now: Date, deadline: Date) =>
  new Date(Math.min(now.getTime() + TIMING.ringMs, deadline.getTime()));

export const extendedDeadline = (deadline: Date, requeuedAt: Date) =>
  new Date(Math.max(deadline.getTime(), requeuedAt.getTime() + TIMING.extensionMs));

export const wrapUpEnd = (now: Date) => addMs(now, TIMING.wrapUpMs);
