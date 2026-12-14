import { daysBetween, instantToZonedTime } from "@handijitcom/date";

import type { CaseFileState, Waiting } from "../types/model";
import { FINAL_STATES } from "./constants";

/** What the waiting days of a file are read from. */
type WaitingInput = {
  /** When the file entered its stage, an ISO 8601 UTC instant. */
  enteredAt: string;
  /** Now, an ISO 8601 UTC instant. */
  now: string;
  /** The company's IANA time zone. */
  timeZone: string;
  state: CaseFileState;
  waitDays: number | null;
  alertDays: number | null;
};

/** The company's day an instant falls on (ORTAK §5). */
const dayOf = (instant: string, timeZone: string): string =>
  instantToZonedTime(Date.parse(instant), { timeZone }).date;

/**
 * How long a file has waited in its stage, in whole calendar days of the company's time zone
 * (a file that entered yesterday evening has waited one day this morning), and the colour its
 * card takes: `warning` once the days pass `waitDays`, `danger` once they pass `alertDays`. A
 * finished file does not wait: its tone is `neutral`.
 */
const waitingOf = ({
  enteredAt,
  now,
  timeZone,
  state,
  waitDays,
  alertDays,
}: WaitingInput): Waiting => {
  const days = Math.max(
    0,
    daysBetween(dayOf(enteredAt, timeZone), dayOf(now, timeZone))
  );
  const tone = FINAL_STATES.has(state)
    ? "neutral"
    : alertDays !== null && days > alertDays
      ? "danger"
      : waitDays !== null && days > waitDays
        ? "warning"
        : "neutral";
  return { days, waitDays, alertDays, tone };
};

export { dayOf, waitingOf };
export type { WaitingInput };
