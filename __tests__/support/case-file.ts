import { DatabaseSync } from "node:sqlite";

import { mergePermissions } from "@handijitcom/access";
import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import { storedFileName } from "@handijitcom/domain-attachment";
import {
  createAttachmentStore,
  migrateAttachmentSchema,
} from "@handijitcom/domain-attachment/sqlite";
import type { AttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import type { SyncReminderStore } from "@handijitcom/domain-reminder";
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

import {
  CASE_FILE_PERMISSIONS,
  CASE_FILE_REOPEN_PERMISSION,
  CASE_FILE_WORKFLOW,
} from "../../lib/index";
import type { RecordRef } from "../../lib/index";
import { createCaseFileService, migrateCaseFileSchema } from "../../lib/sqlite";
import type {
  CaseFileEngine,
  CaseFileServiceOptions,
  SubjectMover,
} from "../../lib/sqlite";

/** 12 November 2026, 10:00 in Istanbul. */
const NOW = Date.parse("2026-11-12T07:00:00.000Z");
const DAY = 86_400_000;

/** The users of the tests: one who may reopen, one who may not. */
const AYSE = "ayse";
const MEHMET = "mehmet";

/** An account of `domain-party`, the files' party. */
const ACCOUNT: RecordRef = {
  type: "party.account",
  id: "0193a3c4-7e21-7a3b-9c4d-00000000a001",
};
/** A work order of the engine, a won file's record. */
const WORK_ORDER: RecordRef = {
  type: "workorder.work_order",
  id: "0193a3c4-7e21-7a3b-9c4d-0000000000b1",
};
/** An id nothing has. */
const MISSING = "0193a3c4-7e21-7a3b-9c4d-000000000000";

type World = {
  db: DatabaseSync;
  data: DataContext;
  cases: CaseFileEngine & SubjectMover;
  workflow: WorkflowEngine;
  tasks: SyncReminderStore;
  attachments: AttachmentStore & SubjectMover;
  /** Moves the clock on. */
  advance: (ms: number) => void;
  /** Attaches a document of `category` to a record; answers its id. */
  attach: (entity: RecordRef, category: string) => string;
};

type WorldOptions = Partial<
  Omit<CaseFileServiceOptions, "workflow" | "tasks" | "attachments">
> & {
  /** Leaves the tasks port out. */
  noTasks?: boolean;
  /** Leaves the attachments port out. */
  noAttachments?: boolean;
};

/** A fresh file with data's, workflow's, the reminders', the attachments' and this module's tables. */
const openWorld = (options: WorldOptions = {}): World => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migrateWorkflowSchema(db);
  migrateReminderSchema(db);
  migrateAttachmentSchema(db);
  migrateCaseFileSchema(db);
  let clock = NOW;
  const data = createDataContext(db, {
    actor: () => AYSE,
    now: () => (clock += 1),
  });
  const tasks = createSqliteReminderStore({ context: data });
  const attachments = createAttachmentStore(data);
  const { noTasks, noAttachments, ...rest } = options;
  const cases = createCaseFileService(data, {
    timeZone: "Europe/Istanbul",
    ...rest,
    workflow: () => workflow,
    ...(noTasks === true ? {} : { tasks }),
    ...(noAttachments === true ? {} : { attachments }),
  });
  const workflow = createWorkflowService(data, {
    workflows: [CASE_FILE_WORKFLOW],
    subjects: { [CASE_FILE_WORKFLOW.subjectType]: cases.subject },
    permissions: createPermissionTable({
      [AYSE]: ["*"],
      [MEHMET]: [],
    }),
    permissionRegistry: mergePermissions(
      WORKFLOW_PERMISSIONS,
      CASE_FILE_PERMISSIONS
    ),
  }) as WorkflowEngine;
  let seed = 0;
  return {
    db,
    data,
    cases,
    workflow,
    tasks,
    attachments,
    advance: (ms) => {
      clock += ms;
    },
    attach: (entity, category) => {
      seed += 1;
      const hash = seed.toString(16).padStart(64, "0");
      attachments.putFile({
        hash,
        storedName: storedFileName(hash, "pdf"),
        size: 100,
        mime: "application/pdf",
        extension: "pdf",
        kind: "pdf",
        width: null,
        height: null,
        thumbnail: null,
      });
      return attachments.createDocument({
        entity,
        category,
        file: { hash, fileName: `${category}.pdf` },
      }).id;
    },
  };
};

/** The sales pipeline the tests define: new, quoted, on hold, won and lost. */
const PIPELINE = {
  label: "Satış fırsatı",
  waitDays: 3,
  alertDays: 7,
  closeReasonRequired: true,
  stages: [
    { key: "new", label: "Yeni" },
    {
      key: "survey",
      label: "Keşif",
      tasks: [{ title: "Keşif randevusu ver", dueDays: 2 }],
    },
    {
      key: "quoted",
      label: "Teklif verildi",
      waitDays: 5,
      requiredFields: ["party"],
      requiredAttachments: ["quote"],
    },
    { key: "waiting", label: "Ertelendi", state: "on_hold" },
    { key: "won", label: "Kazanıldı", state: "done", tone: "success" },
    { key: "lost", label: "Kaybedildi", state: "cancelled", tone: "danger" },
  ],
} as const;

/** The code of `error`'s refusal and its reason, or what was thrown. */
const refusal = (work: () => unknown): { code: string; reason: unknown } => {
  try {
    work();
  } catch (error) {
    const caught = error as { code?: string; details?: { reason?: unknown } };
    return { code: String(caught.code), reason: caught.details?.reason };
  }
  throw new Error("expected a refusal");
};

export {
  ACCOUNT,
  AYSE,
  CASE_FILE_REOPEN_PERMISSION,
  DAY,
  MEHMET,
  MISSING,
  NOW,
  openWorld,
  PIPELINE,
  refusal,
  WORK_ORDER,
};
export type { World, WorldOptions };
