import { coalesce } from "../lib/coalesce";
import { publishChange } from "../realtime/bus";
import { dispatchQueue } from "./distribution.service";

const globalForDispatch = globalThis as unknown as { requestDispatch?: () => Promise<void> };

export const requestDispatch = (globalForDispatch.requestDispatch ??= coalesce(() =>
  dispatchQueue(publishChange),
));
