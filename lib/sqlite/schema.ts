import {
  COMMON_COLUMNS_SQL,
  liveUniqueIndexSql,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import type {
  ModuleStep,
  SqlConnection,
  Transaction,
} from "@handijitcom/data/sqlite";

import { CASE_FILE_TABLES } from "./tables";

/**
 * The module's tables, one schema step (declared in `CASE_FILE_TABLES`).
 *
 * - `casefile_type`: a file type, its code unique among live rows; its stages are a
 *   `@handijitcom/workflow` stage set under the same code.
 * - `casefile_file`: a file; `state`, `stage` and `stage_entered_at` are written only through
 *   the flow (`@handijitcom/workflow`'s ledger holds every move). Its party and the record it
 *   was linked to are polymorphic references.
 * - `casefile_stage_plan`: the planned day of one stage of one file.
 */
const CASE_FILE_SCHEMA_SQL = `
CREATE TABLE casefile_type (
  ${COMMON_COLUMNS_SQL},
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  label_sort TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  wait_days INTEGER CHECK (wait_days IS NULL OR wait_days >= 0),
  alert_days INTEGER CHECK (alert_days IS NULL OR alert_days >= 0),
  close_reason_required INTEGER NOT NULL DEFAULT 0 CHECK (close_reason_required IN (0, 1)),
  ${SEARCH_COLUMN_SQL}
);
${liveUniqueIndexSql("casefile_type_code_idx", "casefile_type", ["code"])};
CREATE INDEX casefile_type_label_idx
  ON casefile_type (label_sort, code) WHERE deleted_at IS NULL;

CREATE TABLE casefile_file (
  ${COMMON_COLUMNS_SQL},
  type_id TEXT NOT NULL REFERENCES casefile_type (id),
  title TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  party_type TEXT,
  party_id TEXT CHECK (party_id IS NULL OR length(party_id) = 36),
  party_name TEXT NOT NULL DEFAULT '',
  owner_user_id TEXT,
  state TEXT NOT NULL CHECK (state IN ('open', 'on_hold', 'done', 'cancelled')),
  stage TEXT,
  stage_entered_at TEXT NOT NULL,
  opened_on TEXT NOT NULL CHECK (length(opened_on) = 10),
  planned_date TEXT CHECK (planned_date IS NULL OR length(planned_date) = 10),
  actual_date TEXT CHECK (actual_date IS NULL OR length(actual_date) = 10),
  revisit_date TEXT CHECK (revisit_date IS NULL OR length(revisit_date) = 10),
  close_reason TEXT NOT NULL DEFAULT '',
  converted_type TEXT,
  converted_id TEXT CHECK (converted_id IS NULL OR length(converted_id) = 36),
  converted_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  ${SEARCH_COLUMN_SQL},
  CHECK ((party_type IS NULL) = (party_id IS NULL)),
  CHECK ((converted_type IS NULL) = (converted_id IS NULL)),
  CHECK (converted_id IS NULL OR converted_at IS NOT NULL)
);
CREATE INDEX casefile_file_board_idx
  ON casefile_file (type_id, state, stage, stage_entered_at) WHERE deleted_at IS NULL;
CREATE INDEX casefile_file_owner_idx
  ON casefile_file (owner_user_id, state) WHERE deleted_at IS NULL;
CREATE INDEX casefile_file_party_idx
  ON casefile_file (party_type, party_id) WHERE deleted_at IS NULL;
CREATE INDEX casefile_file_created_idx ON casefile_file (created_at);

CREATE TABLE casefile_stage_plan (
  ${COMMON_COLUMNS_SQL},
  file_id TEXT NOT NULL REFERENCES casefile_file (id),
  stage TEXT NOT NULL,
  planned_date TEXT NOT NULL CHECK (length(planned_date) = 10)
);
${liveUniqueIndexSql("casefile_stage_plan_idx", "casefile_stage_plan", ["file_id", "stage"])};
`;

/** The steps, in order: step `n` takes the tables from version `n - 1` to `n`. */
const CASE_FILE_SCHEMA_STEPS: readonly ModuleStep[] = Object.freeze([
  CASE_FILE_SCHEMA_SQL,
]);

/** The version this package's service expects. */
const CASE_FILE_SCHEMA_VERSION = CASE_FILE_SCHEMA_STEPS.length;

/** Options of `migrateCaseFileSchema`. */
type MigrateCaseFileOptions = {
  /** The host's transaction helper; default savepoints, which nest in the host's transaction. */
  transaction?: Transaction;
};

/**
 * Brings the module's tables to `CASE_FILE_SCHEMA_VERSION` with `@handijitcom/data`'s module
 * migration (`migrateModule`, version in `casefile_schema`), inside one transaction.
 * Idempotent. Call it after `migrateDataTables` and `@handijitcom/workflow`'s
 * `migrateWorkflowSchema` (which keeps the stage sets and the ledger). A database newer than this
 * package throws data's `SchemaTooNewError` instead of being changed.
 */
const migrateCaseFileSchema = (
  db: SqlConnection,
  { transaction }: MigrateCaseFileOptions = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: "casefile",
    steps: CASE_FILE_SCHEMA_STEPS,
    ...(transaction === undefined ? {} : { transaction }),
  });

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`): its name, layer, tables and steps. No foreign key leaves its own
 * tables (a party, a task, an attachment and a linked record are polymorphic references; the
 * stage sets and the ledger are workflow's, written through its service), so it waits for no
 * other domain module. `casefile_schema`, the version table, is among the tables.
 */
const CASE_FILE_MODULE = Object.freeze({
  name: "casefile",
  layer: "domain",
  tables: Object.freeze(Object.values(CASE_FILE_TABLES)),
  steps: CASE_FILE_SCHEMA_STEPS,
  after: Object.freeze([]),
} as const);

/** The version of the module's tables in `db` (0: none). Reads only. */
const caseFileSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, "casefile");

export {
  CASE_FILE_MODULE,
  CASE_FILE_SCHEMA_SQL,
  CASE_FILE_SCHEMA_STEPS,
  CASE_FILE_SCHEMA_VERSION,
  caseFileSchemaVersion,
  migrateCaseFileSchema,
};
export type { MigrateCaseFileOptions };
