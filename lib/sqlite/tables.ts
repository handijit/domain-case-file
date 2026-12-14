import { defineTable, schemaTable } from "@handijitcom/data";

const PREFIX = "casefile_";

// The module's tables as `@handijitcom/data`'s table registry knows them (ORTAK §2): the class
// of each, its columns with their types, the business keys and the fields folded into `search`.
// The store, the sync and the export archive read these declarations; `CASE_FILE_SCHEMA_SQL`
// makes the same tables. Every table is `main`. A type's stages are a `@handijitcom/workflow`
// stage set and a file's moves its ledger; tasks are `@handijitcom/domain-reminder`'s and
// attachments `@handijitcom/domain-attachment`'s, each referred to by `casefile.file` and the
// id. A file's party is a polymorphic reference (`party.account`).

const fileType = defineTable({
  name: "casefile_type",
  prefix: PREFIX,
  class: "main",
  columns: {
    code: { type: "text", businessKey: true },
    label: { type: "text" },
    // The label's Turkish sort key (`sortKeyTr`, ORTAK §6): the type list's order.
    label_sort: { type: "text" },
    description: { type: "text" },
    wait_days: { type: "integer", nullable: true },
    alert_days: { type: "integer", nullable: true },
    close_reason_required: { type: "boolean" },
  },
  search: ["code", "label"],
  description:
    "A file type: its code (also the key of its stage set in @handijitcom/workflow), label, waiting thresholds and whether cancelling asks a reason. The id is fixed by the code, so two computers that define the same type keep one row.",
});

const file = defineTable({
  name: "casefile_file",
  prefix: PREFIX,
  class: "main",
  columns: {
    type_id: { type: "id", references: "casefile_type" },
    title: { type: "text" },
    reference: { type: "text" },
    party_type: { type: "text", nullable: true },
    party_id: { type: "id", nullable: true },
    party_name: { type: "text" },
    owner_user_id: { type: "text", nullable: true },
    state: { type: "text" },
    stage: { type: "text", nullable: true },
    stage_entered_at: { type: "instant" },
    opened_on: { type: "date" },
    planned_date: { type: "date", nullable: true },
    actual_date: { type: "date", nullable: true },
    revisit_date: { type: "date", nullable: true },
    close_reason: { type: "text" },
    converted_type: { type: "text", nullable: true },
    converted_id: { type: "id", nullable: true },
    converted_at: { type: "instant", nullable: true },
    note: { type: "text" },
  },
  search: ["title", "reference", "party_name", "note"],
  description:
    "A case file: its type, title and number, main party, owner, state and stage as the flow wrote them with the moment it entered the stage, the opening, planned and actual days, the day to take it up again, the closing reason and the record it was linked to.",
});

const stagePlan = defineTable({
  name: "casefile_stage_plan",
  prefix: PREFIX,
  class: "main",
  columns: {
    file_id: { type: "id", references: "casefile_file" },
    stage: { type: "text" },
    planned_date: { type: "date" },
  },
  description:
    "The day one stage of one file is planned to be reached; one per file and stage among live rows, its id fixed by the two, so two computers that plan the same stage keep one row.",
});

/** The module's tables, in sync order (a row's references travel before it). */
const CASE_FILE_TABLES = Object.freeze({
  fileType,
  file,
  stagePlan,
  /** `casefile_schema`, the version `migrateCaseFileSchema` records (auxiliary). */
  schema: schemaTable(PREFIX),
});

export { CASE_FILE_TABLES };
