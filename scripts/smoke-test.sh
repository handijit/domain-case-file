#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers from npm, loads both entries
# by their published names as an ES module and as CommonJS, and runs real work through them: a
# migrated file where a sales file moves into a stage that makes its task, is refused a stage
# whose condition it lacks, and is won with a link to its work order.
# Run it after `npm run build`. Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$TARBALL" "@handijitcom/data@^2.1.0" "@handijitcom/workflow@^1.1.0" \
  "@handijitcom/access@^1.1.0" "@handijitcom/date@^1.0.0" "@handijitcom/tr@^1.1.0" \
  "@handijitcom/formula@^1.0.0" "@handijitcom/domain-reminder@^1.2.0"

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { mergePermissions } from "@handijitcom/access";
import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { createSqliteReminderStore, migrateReminderSchema } from "@handijitcom/domain-reminder/sqlite";
import { WORKFLOW_PERMISSIONS } from "@handijitcom/workflow";
import { createWorkflowService, migrateWorkflowSchema } from "@handijitcom/workflow/sqlite";
import { createPermissionTable } from "@handijitcom/workflow/testing";
import { CASE_FILE_PERMISSIONS, CASE_FILE_TYPE, CASE_FILE_WORKFLOW, isCaseFileError } from "@handijitcom/domain-case-file";
import { CASE_FILE_MODULE, createCaseFileService, migrateCaseFileSchema } from "@handijitcom/domain-case-file/sqlite";

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateWorkflowSchema(db);
migrateReminderSchema(db);
migrateCaseFileSchema(db);
const data = createDataContext(db, { actor: () => "ayse" });
const cases = createCaseFileService(data, { workflow: () => workflow, tasks: createSqliteReminderStore({ context: data }) });
const workflow = createWorkflowService(data, {
  workflows: [CASE_FILE_WORKFLOW],
  subjects: { [CASE_FILE_TYPE]: cases.subject },
  permissions: createPermissionTable({ ayse: ["*"] }),
  permissionRegistry: mergePermissions(WORKFLOW_PERMISSIONS, CASE_FILE_PERMISSIONS),
});
cases.fileTypes.define("sales", {
  stages: [
    { key: "new", label: "Yeni" },
    { key: "survey", label: "Keşif", tasks: [{ title: "Keşif randevusu ver", dueDays: 2 }] },
    { key: "quoted", label: "Teklif", requiredFields: ["party"] },
    { key: "won", label: "Kazanıldı", state: "done" },
  ],
});
const file = cases.files.save({ type: "sales", title: "Kombi", ownerUserId: "ayse" });
cases.files.move(file.id, "survey");
let reason;
try {
  cases.files.move(file.id, "quoted");
} catch (error) {
  if (isCaseFileError(error)) reason = error.details.reason;
}
const won = cases.files.convert(file.id, { target: { type: "workorder.work_order", id: "0193a3c4-7e21-7a3b-9c4d-0000000000b1" } });
if (
  cases.files.tasks(file.id).length !== 1 ||
  reason !== "blocked" ||
  won.file.stage !== "won" ||
  CASE_FILE_MODULE.name !== "casefile"
)
  throw new Error("ESM: the entries do not work together");
console.log("@handijitcom/domain-case-file and its /sqlite entry: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { DatabaseSync } = require("node:sqlite");

const { migrateDataTables } = require("@handijitcom/data/sqlite");
const { CaseFileError, transitionBetween } = require("@handijitcom/domain-case-file");
const { migrateCaseFileSchema, CASE_FILE_SCHEMA_VERSION } = require("@handijitcom/domain-case-file/sqlite");

if (new CaseFileError("x", "BLOCKED").name !== "CaseFileError" || transitionBetween("open", "on_hold") !== "hold")
  throw new Error("CJS: the pure entry is broken");
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
if (migrateCaseFileSchema(db).to !== CASE_FILE_SCHEMA_VERSION)
  throw new Error("CJS: the sqlite entry is broken");
console.log("@handijitcom/domain-case-file and its /sqlite entry: CJS OK");
JS

node esm.mjs
node cjs.cjs
