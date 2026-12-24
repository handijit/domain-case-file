# @handijitcom/domain-case-file

> Formerly `@handijit/domain-case-file` 0.1.1 (unpublished); see [Migrating](#migrating-from-handijitdomain-case-file).

[![npm version](https://img.shields.io/npm/v/@handijitcom/domain-case-file.svg)](https://www.npmjs.com/package/@handijitcom/domain-case-file)
[![license](https://img.shields.io/npm/l/@handijitcom/domain-case-file.svg)](./LICENSE)

Case files of Han Dijit's desktop programs, on `@handijitcom/data`'s contract layer: the file
under the service engine's sales pipeline (`@handijitcom/domain-opportunity` keeps one file per
opportunity). A **file type** is a list of stages, kept as a `@handijitcom/workflow` stage set; a
**file** moves along its type's stages on a **board**, waits in each for a number of days whose
colour the board shows, has an owner, planned and actual days, **tasks** and **attachments**, and
is finally closed: won with a link to the record it became, or lost with a reason.

- **The stages are workflow's.** `fileTypes.define(code, { stages })` keeps the type's row and
  writes its stages as the workflow stage set of the same code; each stage sits in one of the
  four core states (open, on hold, done, cancelled) of the package's flow, and every move is a
  row of workflow's ledger.
- **The board.** `files.board(type)`: a column per stage, the longest waiting card first, each
  card with its waiting days in the company's time zone, the colour its stage's thresholds give
  (`warning`, `danger`), whether its planned day is past, and its attachment count.
- **Stage rules.** A stage may ask for the file's fields (or the host's) and for attachment
  categories before a file enters it, and make tasks (due in some days, for the owner, nobody or
  a named user) when it does; losing a file may ask for a reason; an on-hold stage asks for a day
  to take the file up again.
- **One transaction per step.** The file's row, workflow's ledger row, the tasks and the copied
  attachments are written together or not at all, nested in the caller's transaction.
- **Ports, not SQL, to the neighbours (ORTAK §2).** Tasks go through `@handijitcom/domain-reminder`'s
  store, attachments through `@handijitcom/domain-attachment`'s records, the stages and the ledger
  through workflow's service. No foreign key leaves the module's tables: a party, a task, an
  attachment and a linked record are polymorphic references.
- **Refusals in ORTAK §10's codes** with the refusal in `details.reason`. No encrypted field
  (ORTAK §9).

## Table of contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Tables](#tables)
- [API reference](#api-reference)
- [Semantics](#semantics)
- [Errors](#errors)
- [Merged cards](#merged-cards)
- [Contributing](#contributing)
- [Releasing](#releasing)
- [Migrating from @handijit/domain-case-file](#migrating-from-handijitdomain-case-file)
- [License](#license)

## Requirements

- Node.js 24 or later (`node:sqlite`), or Electron's utility process, for the `/sqlite` entry.
- The peers `@handijitcom/data` ^2.1, `@handijitcom/workflow` ^1.1, `@handijitcom/access` ^1.1,
  `@handijitcom/date` ^1.0 and `@handijitcom/tr` ^1.1.
- `@handijitcom/domain-reminder` ^1.2 or ^2 and `@handijitcom/domain-attachment` ^1.1 or ^2 are optional
  peers: their types describe the tasks and attachments ports; without a port the service runs
  and refuses only what needs it (`tasksUnavailable`, `attachmentsUnavailable`).

## Installation

```sh
npm install @handijitcom/domain-case-file @handijitcom/data @handijitcom/workflow \
  @handijitcom/access @handijitcom/date @handijitcom/tr
```

## Quick start

A sales pipeline: a type, a file, a move that makes a task, a move a condition blocks, the board
and the win.

```ts
import { DatabaseSync } from "node:sqlite";

import { mergePermissions } from "@handijitcom/access";
import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  createSqliteReminderStore,
  migrateReminderSchema,
} from "@handijitcom/domain-reminder/sqlite";
import { WORKFLOW_PERMISSIONS } from "@handijitcom/workflow";
import {
  createWorkflowService,
  migrateWorkflowSchema,
} from "@handijitcom/workflow/sqlite";
import { createPermissionTable } from "@handijitcom/workflow/testing";
import {
  CASE_FILE_PERMISSIONS,
  CASE_FILE_TYPE,
  CASE_FILE_WORKFLOW,
} from "@handijitcom/domain-case-file";
import {
  createCaseFileService,
  migrateCaseFileSchema,
} from "@handijitcom/domain-case-file/sqlite";

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateWorkflowSchema(db);
migrateReminderSchema(db);
migrateCaseFileSchema(db);
const data = createDataContext(db, { actor: () => "ayse" });

const cases = createCaseFileService(data, {
  // Read on every call: the two services refer to each other.
  workflow: () => workflow,
  tasks: createSqliteReminderStore({ context: data }),
});
const workflow = createWorkflowService(data, {
  workflows: [CASE_FILE_WORKFLOW],
  subjects: { [CASE_FILE_TYPE]: cases.subject },
  // In a program: the check over @handijitcom/access's store.
  permissions: createPermissionTable({ ayse: ["*"] }),
  permissionRegistry: mergePermissions(
    WORKFLOW_PERMISSIONS,
    CASE_FILE_PERMISSIONS
  ),
});

cases.fileTypes.define("sales", {
  label: "Satış fırsatı",
  closeReasonRequired: true,
  stages: [
    { key: "new", label: "Yeni" },
    {
      key: "survey",
      label: "Keşif",
      tasks: [{ title: "Keşif randevusu ver", dueDays: 2 }],
    },
    { key: "quoted", label: "Teklif verildi", requiredFields: ["party"] },
    { key: "won", label: "Kazanıldı", state: "done" },
    { key: "lost", label: "Kaybedildi", state: "cancelled" },
  ],
});

const file = cases.files.save({
  type: "sales",
  title: "Kombi değişimi",
  ownerUserId: "ayse",
});
cases.files.move(file.id, "survey"); // makes the survey task, due in two days
cases.files.tasks(file.id); // [{ title: "Keşif randevusu ver", … }]

try {
  cases.files.move(file.id, "quoted");
} catch (error) {
  // BLOCKED, details.reason "blocked", details.blockers: the party is empty.
}

cases.files.board("sales").columns[1]; // { stage: "survey", count: 1, cards: [{ waiting, … }] }
cases.files.convert(file.id, {
  target: {
    type: "workorder.work_order",
    id: "0193a3c4-7e21-7a3b-9c4d-0000000000b1",
  },
}); // done, in "won", linked to the work order
```

## Tables

| Table                 | Class | What                                                                                                                                                                                                                                                                                                           |
| --------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `casefile_type`       | main  | A file type: its code (unique among live rows, the key of its stage set), label (`label_sort`, Turkish order), waiting thresholds and whether losing asks a reason. The id is fixed by the code.                                                                                                               |
| `casefile_file`       | main  | A file: its type, title, number, party (`party_type` + `party_id`, a display name), owner, state and stage as the flow wrote them with the moment it entered the stage, the opening, planned, actual and revisit days, the closing reason and the record it was linked to (`converted_type` + `converted_id`). |
| `casefile_stage_plan` | main  | The planned day of one stage of one file; the id is fixed by the two.                                                                                                                                                                                                                                          |

`CASE_FILE_MODULE` (`name: "casefile"`, `layer: "domain"`, one step, `after: []`) joins an
engine's migration chain after workflow.

## API reference

### Pure (`@handijitcom/domain-case-file`)

| Export                                                                                                                                               | What                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CASE_FILE_WORKFLOW`, `createCaseFileWorkflow(texts)`                                                                                                | The core flow (`casefile.file`): open, on hold (a revisit day required), done, cancelled; `hold`, `resume`, `complete`, `convert`, `cancel`, `reopen` (reason and `casefile.file.reopen` required). |
| `CASE_FILE_PERMISSIONS`, `CASE_FILE_REOPEN_PERMISSION`                                                                                               | The permission registry to merge into the program's.                                                                                                                                                |
| `checkFileType(code, input, context)`                                                                                                                | The check `fileTypes.define` runs: every problem at once, each at its path.                                                                                                                         |
| `waitingOf(input)`, `dayOf(instant, timeZone)`                                                                                                       | A card's waiting days and tone; the company's day of an instant.                                                                                                                                    |
| `transitionBetween(from, to)`                                                                                                                        | The flow's transition a stage move takes between two states.                                                                                                                                        |
| `CASE_FILE_TEXTS`, `mergeCaseFileTexts`, `fillText`                                                                                                  | The Turkish texts, a program's words over them, the `{name}` filler.                                                                                                                                |
| `CaseFileError`, `caseFileError`, `isCaseFileError`, `reviveCaseFileError`, `CASE_FILE_REFUSAL_CODES`                                                | The refusal class and its codes.                                                                                                                                                                    |
| `createCaseFileClient(invoke)`, `createCaseFileDispatcher(engine, { readOnly })`, `CASE_FILE_METHODS`, `CASE_FILE_WRITE_METHODS`, `isCaseFileMethod` | The service over `@handijitcom/data`'s bridge.                                                                                                                                                      |
| `CASE_FILE_STATES`, `FINAL_STATES`, `OWN_FIELDS`, `LIMITS`, `TYPE_CODE`, `STAGE_KEY`, `RECORD_TYPE`, …                                               | The lists and limits.                                                                                                                                                                               |

### SQLite (`@handijitcom/domain-case-file/sqlite`)

| Export                                                                                                                                             | What                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrateCaseFileSchema(db)`, `caseFileSchemaVersion(db)`, `CASE_FILE_MODULE`, `CASE_FILE_SCHEMA_SQL`, `CASE_FILE_SCHEMA_STEPS`, `CASE_FILE_TABLES` | The tables, one step.                                                                                                                                                                                                                                   |
| `createCaseFileService(data, options)`                                                                                                             | The service: `workflow` (required), `tasks`, `attachments`, `fields` and `values` (the host's fields a stage may ask for), `timeZone`, `actor`, `texts`. Answers the service with `subject` (workflow's adapter for `casefile.file`) and `as(actorId)`. |

The service's methods:

- `fileTypes`: `define(code, input)`, `get(code)`, `list()`, `remove(code)`.
- `files`: `save(input)`, `get(id)`, `list(query)`, `move(id, stage, { reason, version, revisitDate })`,
  `board(type, { ownerUserId, search, limit, includeClosed })`,
  `convert(id, { target, stage, copyAttachments, reason, version })`,
  `reopen(id, { reason, stage, version })`, `remove(id, version)`, `restore(id, version)`,
  `planStage(id, stage, day | null)`, `timeline(id)`, `history(id)`, `tasks(id, status)`,
  `addTask(id, input)`, `attachments(id)`.

## Semantics

- **Waiting days** are whole calendar days of the company's time zone (`data_company.time_zone`,
  else `Europe/Istanbul`, or the `timeZone` option) since the file entered its stage. A card
  turns to `warning` past the stage's (else the type's) `waitDays` (default 3) and to `danger`
  past `alertDays`; a closed file is `neutral`.
- **A move** goes inside a state, or into another by the flow's transition (`hold`, `resume`,
  `complete`, `cancel`, `reopen`). Before it, the target stage's required fields and attachment
  categories are checked; the move's own revisit day counts. After it, the stage's tasks are made,
  but not one whose title is still open on the file.
- **Closing.** Entering a done or cancelled stage writes the actual day and the reason;
  reopening clears both and the linked record. `files.convert` enters the asked or first done
  stage with the record the file became (a won opportunity's work order) and may copy the file's
  attachments to it; a file is linked once until it is reopened.
- **The type list** is in Turkish order of the labels (`sortKeyTr`), then the codes.
- **Search** folds Turkish letters (`searchWords`) over the title, number, party name and note.

## Errors

| Code           | `details.reason`                                                                                                            |
| -------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `INVALID`      | `invalid` (`fields` names each), `reasonRequired`                                                                           |
| `NOT_FOUND`    | `notFound`, `typeNotFound`, `unknownStage`                                                                                  |
| `WRONG_STATUS` | `alreadyConverted`, `notConvertible` (`details.blockers`)                                                                   |
| `BLOCKED`      | `blocked` (`details.blockers`: fields and attachment categories), `typeInUse`, `tasksUnavailable`, `attachmentsUnavailable` |
| `FORBIDDEN`    | `noActor`                                                                                                                   |

The flow's own refusals (a revisit day missing, the reopen permission) come as
`@handijitcom/workflow`'s `WorkflowError`; a stale `version` as data's `VERSION_CONFLICT`.

## Merged cards

When two cards become one, `moveSubject(type, fromId, toId, reason?)` moves the files' parties and
the records they were converted to. Call it from domain-party's hooks, inside the merge's
transaction; a merge refused later takes everything back.

```ts
const party = createPartyStore(data, {
  onContactMerge: (from, to) => {
    cases.moveSubject("party.contact", from, to);
  },
  onAccountMerge: (from, to) => {
    cases.moveSubject("party.account", from, to);
  },
});
```

It answers `{ moved, merged }`; each moved row is journaled and keeps its version.

## Contributing

`npm run verify` runs lint, the architecture rules, the type check, the tests (100 % of
statements, branches, functions and lines), the build, the build checks, the size budgets,
publint, attw and the smoke test of the packed tarball.

## Releasing

A push to `master` with a new `version` runs `.github/workflows/publish.yml`: verify, publish
with provenance, tag and release.

## Migrating from @handijit/domain-case-file

| 0.1.1                                                                                                                                                                                                 | 1.0.0                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `@handijit/*` peers                                                                                                                                                                                   | `@handijitcom/*`; tasks and attachments are optional peers                                                     |
| Error codes `INVALID_INPUT`, `TYPE_NOT_FOUND`, `UNKNOWN_STAGE`, `TYPE_IN_USE`, `REASON_REQUIRED`, `ALREADY_CONVERTED`, `NOT_CONVERTIBLE`, `TASKS_UNAVAILABLE`, `ATTACHMENTS_UNAVAILABLE`, `FORBIDDEN` | ORTAK §10 codes with `details.reason` (see [Errors](#errors))                                                  |
| `CASEFILE_TEXTS`, `withCaseFileTexts`, `fill`; texts keyed by code                                                                                                                                    | `CASE_FILE_TEXTS`, `mergeCaseFileTexts`, `fillText`; `errors` keyed by reason                                  |
| `CASEFILE_*` names, permission `casefile.reopen`                                                                                                                                                      | `CASE_FILE_*`, permission `casefile.file.reopen`                                                               |
| Two schema steps                                                                                                                                                                                      | One step, `CASE_FILE_MODULE`                                                                                   |
| `kayda çevir` for lawsuits, applications, scholarships and objections: `convertLabel`, `convertTarget`, `convertStage`, `files.conversionDraft`                                                       | Removed (not in the engines' scope); `files.convert` links the record and enters the asked or first done stage |
| The sequential stage lock (`sequential`), a stage's default owner and due days, `files.assignStage`, the board's and timeline's stage owner and due day                                               | Removed (staged files are not in the engines' scope)                                                           |
| A parent file (`parentId`)                                                                                                                                                                            | Removed                                                                                                        |
| `/testing` (memory ports)                                                                                                                                                                             | Removed: the tests use the real reminder and attachment stores                                                 |

## License

[MIT](./LICENSE)
