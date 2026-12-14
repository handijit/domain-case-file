import { DatabaseSync } from "node:sqlite";

import { mergePermissions } from "@handijitcom/access";
import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  createSqliteReminderStore,
  migrateReminderSchema,
} from "@handijitcom/domain-reminder/sqlite";
import { WORKFLOW_PERMISSIONS } from "@handijitcom/workflow";
import type { WorkflowEngine } from "@handijitcom/workflow";
import {
  createWorkflowService,
  migrateWorkflowSchema,
} from "@handijitcom/workflow/sqlite";
import { createPermissionTable } from "@handijitcom/workflow/testing";
import { expect, test } from "vitest";

import {
  CASE_FILE_PERMISSIONS,
  CASE_FILE_TYPE,
  CASE_FILE_WORKFLOW,
} from "../lib/index";
import { createCaseFileService, migrateCaseFileSchema } from "../lib/sqlite";

// The README's quick start, as written there.
test("quick start", () => {
  const db = new DatabaseSync(":memory:");
  migrateDataTables(db);
  migrateWorkflowSchema(db);
  migrateReminderSchema(db);
  migrateCaseFileSchema(db);
  const data = createDataContext(db, { actor: () => "ayse" });

  const cases = createCaseFileService(data, {
    workflow: () => workflow,
    tasks: createSqliteReminderStore({ context: data }),
  });
  const workflow = createWorkflowService(data, {
    workflows: [CASE_FILE_WORKFLOW],
    subjects: { [CASE_FILE_TYPE]: cases.subject },
    permissions: createPermissionTable({ ayse: ["*"] }),
    permissionRegistry: mergePermissions(
      WORKFLOW_PERMISSIONS,
      CASE_FILE_PERMISSIONS
    ),
  }) as WorkflowEngine;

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
  cases.files.move(file.id, "survey");
  expect(cases.files.tasks(file.id)).toMatchObject([
    { title: "Keşif randevusu ver", assigneeUserId: "ayse" },
  ]);
  expect(() => cases.files.move(file.id, "quoted")).toThrow(
    expect.objectContaining({
      code: "BLOCKED",
      details: expect.objectContaining({ reason: "blocked" }) as unknown,
    }) as Error
  );
  expect(cases.files.board("sales").columns[1]).toMatchObject({
    stage: "survey",
    count: 1,
  });
  const won = cases.files.convert(file.id, {
    target: {
      type: "workorder.work_order",
      id: "0193a3c4-7e21-7a3b-9c4d-0000000000b1",
    },
  });
  expect(won.file).toMatchObject({ state: "done", stage: "won" });
});
