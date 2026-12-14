import { describe, expect, test } from "vitest";

import {
  CASE_FILE_TEXTS,
  CaseFileError,
  checkFileType,
  DEFAULT_WAIT_DAYS,
} from "../../lib/index";
import type { FileTypeContext } from "../../lib/index";

const CONTEXT: FileTypeContext = {
  texts: CASE_FILE_TEXTS,
  hostFields: new Set(["budget"]),
  tasks: true,
  attachments: true,
};

/** The fields of the refusal `checkFileType` throws, as `field: message`. */
const issues = (
  code: unknown,
  input: unknown,
  context: FileTypeContext = CONTEXT
): Record<string, string> => {
  try {
    checkFileType(code, input, context);
  } catch (error) {
    expect(error).toBeInstanceOf(CaseFileError);
    expect((error as CaseFileError).code).toBe("INVALID");
    expect((error as CaseFileError).details).toEqual({ reason: "invalid" });
    return Object.fromEntries(
      (error as CaseFileError).fields.map((f) => [f.field, f.message])
    );
  }
  throw new Error("expected a refusal");
};

describe("checkFileType", () => {
  test("fills every default of a minimal type", () => {
    expect(
      checkFileType(
        "sales",
        { stages: [{ key: "new", label: " Yeni " }] },
        CONTEXT
      )
    ).toEqual({
      code: "sales",
      label: "sales",
      description: "",
      waitDays: DEFAULT_WAIT_DAYS,
      alertDays: null,
      closeReasonRequired: false,
      stages: [
        {
          key: "new",
          label: "Yeni",
          state: "open",
          order: 0,
          tone: "neutral",
          waitDays: null,
          alertDays: null,
          requiredFields: [],
          requiredAttachments: [],
          tasks: [],
          description: "",
        },
      ],
    });
  });

  test("keeps everything a full type gives, without repeats", () => {
    const type = checkFileType(
      "proj.x-1",
      {
        label: "Proje",
        description: "Kurumsal projeler",
        waitDays: null,
        alertDays: 10,
        closeReasonRequired: true,
        stages: [
          {
            key: "new",
            label: "Yeni",
            tone: "info",
            waitDays: 2,
            alertDays: 4,
            requiredFields: ["party", "budget", "party"],
            requiredAttachments: ["quote", " quote "],
            tasks: [
              { title: "Ara", dueDays: 1, assignee: "none" },
              {
                title: "Yaz",
                description: "Teklif",
                assignee: { userId: "u1" },
              },
              { title: "Gör", assignee: "owner" },
            ],
            description: "İlk temas",
          },
          { key: "won", label: "Kazanıldı", state: "done" },
        ],
      },
      CONTEXT
    );
    expect(type.label).toBe("Proje");
    expect(type.waitDays).toBeNull();
    expect(type.alertDays).toBe(10);
    expect(type.closeReasonRequired).toBe(true);
    expect(type.stages[0]).toMatchObject({
      tone: "info",
      waitDays: 2,
      alertDays: 4,
      requiredFields: ["party", "budget"],
      requiredAttachments: ["quote"],
      tasks: [
        { title: "Ara", description: "", dueDays: 1, assignee: "none" },
        {
          title: "Yaz",
          description: "Teklif",
          dueDays: null,
          assignee: { userId: "u1" },
        },
        { title: "Gör", description: "", dueDays: null, assignee: "owner" },
      ],
      description: "İlk temas",
    });
    expect(type.stages[1]).toMatchObject({ state: "done", order: 1 });
  });

  test("refuses every problem at once, each at its path", () => {
    expect(
      issues("Bad Code", {
        label: "",
        description: 5,
        waitDays: -1,
        alertDays: 1.5,
        closeReasonRequired: "yes",
        bogus: 1,
        stages: [
          {
            key: "Bad",
            label: "x".repeat(121),
            state: "nope",
            tone: "bogus",
            waitDays: 5,
            alertDays: 5,
            requiredFields: ["bogus", 3],
            requiredAttachments: [""],
            tasks: [
              5,
              { title: "", dueDays: 4000, assignee: "x" },
              { title: "a", assignee: { userId: "" } },
              { title: "a", assignee: { userId: "u", extra: 1 } },
              { title: "a", assignee: { userId: "u".repeat(129) } },
            ],
            extra: 1,
          },
          { key: "Bad", label: "Yeni" },
          5,
        ],
      })
    ).toEqual({
      code: CASE_FILE_TEXTS.invalid.code,
      label: CASE_FILE_TEXTS.invalid.required,
      description: CASE_FILE_TEXTS.invalid.required,
      waitDays: "0 ile 3650 arasında tam gün sayısı olmalı.",
      alertDays: "0 ile 3650 arasında tam gün sayısı olmalı.",
      closeReasonRequired: CASE_FILE_TEXTS.invalid.boolean,
      bogus: CASE_FILE_TEXTS.invalid.unknownField,
      "stages[0].extra": CASE_FILE_TEXTS.invalid.unknownField,
      "stages[0].key": CASE_FILE_TEXTS.invalid.stageKey,
      "stages[0].state": CASE_FILE_TEXTS.invalid.state,
      "stages[0].tone": CASE_FILE_TEXTS.invalid.tone,
      "stages[0].alertDays": CASE_FILE_TEXTS.invalid.alertAfterWait,
      "stages[0].requiredFields[0]":
        "“bogus” bu dosyanın alanlarından biri değil.",
      "stages[0].requiredFields[1]": "“3” bu dosyanın alanlarından biri değil.",
      "stages[0].requiredAttachments[0]": CASE_FILE_TEXTS.invalid.required,
      "stages[0].tasks[0]": CASE_FILE_TEXTS.invalid.required,
      "stages[0].tasks[0].title": CASE_FILE_TEXTS.invalid.required,
      "stages[0].tasks[1].title": CASE_FILE_TEXTS.invalid.required,
      "stages[0].tasks[1].dueDays":
        "0 ile 3650 arasında tam gün sayısı olmalı.",
      "stages[0].tasks[1].assignee": CASE_FILE_TEXTS.invalid.assignee,
      "stages[0].tasks[2].assignee": CASE_FILE_TEXTS.invalid.assignee,
      "stages[0].tasks[3].assignee": CASE_FILE_TEXTS.invalid.assignee,
      "stages[0].tasks[4].assignee": CASE_FILE_TEXTS.invalid.assignee,
      "stages[0].label": "En çok 120 karakter olabilir.",
      "stages[1].key": CASE_FILE_TEXTS.invalid.stageKey,
      "stages[2]": CASE_FILE_TEXTS.invalid.required,
      "stages[2].key": CASE_FILE_TEXTS.invalid.stageKey,
      "stages[2].label": CASE_FILE_TEXTS.invalid.required,
    });
  });

  test("refuses a repeated key, the alert before the wait and a type without an open stage", () => {
    expect(
      issues("sales", {
        waitDays: 5,
        alertDays: 2,
        stages: [
          { key: "won", label: "Kazanıldı", state: "done" },
          { key: "won", label: "Yine", state: "done", alertDays: 4 },
        ],
      })
    ).toEqual({
      alertDays: CASE_FILE_TEXTS.invalid.alertAfterWait,
      "stages[1].key": CASE_FILE_TEXTS.invalid.duplicateStage,
      "stages[1].alertDays": CASE_FILE_TEXTS.invalid.alertAfterWait,
      stages: CASE_FILE_TEXTS.invalid.noOpenStage,
    });
    expect(issues("sales", { stages: [] })).toEqual({
      stages: CASE_FILE_TEXTS.invalid.noOpenStage,
    });
    expect(issues("sales", { stages: "x" })).toEqual({
      stages: CASE_FILE_TEXTS.invalid.noOpenStage,
    });
    expect(issues(5, null)).toEqual({
      code: CASE_FILE_TEXTS.invalid.code,
      input: CASE_FILE_TEXTS.invalid.required,
      stages: CASE_FILE_TEXTS.invalid.noOpenStage,
    });
  });

  test("refuses lists that are not lists and ports the program did not wire", () => {
    expect(
      issues("sales", {
        stages: [
          {
            key: "new",
            label: "Yeni",
            requiredFields: "party",
            requiredAttachments: "quote",
            tasks: "Ara",
          },
        ],
      })
    ).toEqual({
      "stages[0].requiredFields": CASE_FILE_TEXTS.invalid.required,
      "stages[0].requiredAttachments": CASE_FILE_TEXTS.invalid.required,
      "stages[0].tasks": CASE_FILE_TEXTS.invalid.required,
    });
    expect(
      issues(
        "sales",
        {
          stages: [
            {
              key: "new",
              label: "Yeni",
              requiredFields: ["budget"],
              requiredAttachments: ["quote"],
              tasks: [{ title: "Ara" }],
            },
          ],
        },
        { ...CONTEXT, hostFields: new Set(), tasks: false, attachments: false }
      )
    ).toEqual({
      "stages[0].requiredFields[0]":
        "“budget” bu dosyanın alanlarından biri değil.",
      "stages[0].requiredAttachments": CASE_FILE_TEXTS.invalid.noAttachments,
      "stages[0].tasks": CASE_FILE_TEXTS.invalid.noTasks,
    });
    // Empty lists ask for nothing, wired or not.
    expect(
      checkFileType(
        "sales",
        {
          stages: [
            { key: "new", label: "Yeni", requiredAttachments: [], tasks: [] },
          ],
        },
        { ...CONTEXT, tasks: false, attachments: false }
      ).stages[0]?.tasks
    ).toEqual([]);
  });
});
