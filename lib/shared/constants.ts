import type { CaseFileState } from "../types/model";

/** The record type of a case file, also its flow's key in `@handijitcom/workflow` (ORTAK §2). */
const CASE_FILE_TYPE = "casefile.file";

/** The record type of a file type (`casefile_type`). */
const FILE_TYPE_TYPE = "casefile.type";

/** The record type of one stage's plan of one file (`casefile_stage_plan`). */
const STAGE_PLAN_TYPE = "casefile.stage_plan";

/** The four core states, in board order. */
const CASE_FILE_STATES: readonly CaseFileState[] = Object.freeze([
  "open",
  "on_hold",
  "done",
  "cancelled",
]);

/** The states a file is finished in. */
const FINAL_STATES: ReadonlySet<CaseFileState> = new Set<CaseFileState>([
  "done",
  "cancelled",
]);

/** The permission that reopens a finished or cancelled file (`@handijitcom/access`, ORTAK §10). */
const CASE_FILE_REOPEN_PERMISSION = "casefile.file.reopen";

/** The flow's field an on-hold stage asks for. */
const REVISIT_FIELD = "revisit_date";

/** The file's own fields a stage may ask for, by their keys. */
const OWN_FIELDS = Object.freeze([
  "reference",
  "party",
  "owner",
  "plannedDate",
  "revisitDate",
  "note",
] as const);

/** A file type's code: what workflow takes as a stage set's key, lower case. */
const TYPE_CODE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;

/** A stage's key, as workflow takes it. */
const STAGE_KEY = /^[a-z][a-z0-9_]{0,63}$/;

/** A record type of another package (`party.account`, `workorder.work_order`; ORTAK §2). */
const RECORD_TYPE = /^(?=.{3,64}$)[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$/;

/** The days a file waits in a stage before its card turns to `warning`, unless the type says. */
const DEFAULT_WAIT_DAYS = 3;
/** The most days a threshold, a task's due day or a stage's due day may name. */
const MAX_DAYS = 3650;
/** A list's page, unless the call asks for another. */
const DEFAULT_LIMIT = 100;
/** The cards of one board column, unless the call asks for another number. */
const DEFAULT_BOARD_LIMIT = 50;
/** The most rows one call answers. */
const MAX_LIMIT = 500;

/** Text lengths, in characters. */
const LIMITS = Object.freeze({
  label: 120,
  description: 500,
  title: 300,
  reference: 100,
  partyName: 200,
  note: 4000,
  reason: 300,
  taskTitle: 200,
  taskDescription: 2000,
  category: 64,
  userId: 128,
} as const);

export {
  CASE_FILE_REOPEN_PERMISSION,
  CASE_FILE_STATES,
  CASE_FILE_TYPE,
  DEFAULT_BOARD_LIMIT,
  DEFAULT_LIMIT,
  DEFAULT_WAIT_DAYS,
  FILE_TYPE_TYPE,
  FINAL_STATES,
  LIMITS,
  MAX_DAYS,
  MAX_LIMIT,
  OWN_FIELDS,
  RECORD_TYPE,
  REVISIT_FIELD,
  STAGE_KEY,
  STAGE_PLAN_TYPE,
  TYPE_CODE,
};
