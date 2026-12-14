import { DatabaseSync } from "node:sqlite";

import { newId } from "@handijitcom/data";
import {
  createDataContext,
  initCompany,
  migrateDataTables,
} from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { createCaseFileService } from "../../lib/sqlite";
import type { CaseFileServiceOptions } from "../../lib/sqlite";
import { AYSE, DAY, openWorld, PIPELINE, refusal } from "../support/case-file";

describe("the service's options", () => {
  test("refuses a program's mistakes as TypeError", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    const data = createDataContext(db);
    const make = (options: unknown) => () =>
      createCaseFileService(data, options as CaseFileServiceOptions);
    expect(make(undefined)).toThrow(TypeError);
    expect(make({})).toThrow(/options.workflow/);
    expect(make({ workflow: null })).toThrow(/options.workflow/);
    expect(make({ workflow: {} })).toThrow(/options.workflow/);
    const workflow = () => ({}) as never;
    expect(make({ workflow, fields: { "1x": "Bütçe" } })).toThrow(/host field/);
    expect(make({ workflow, fields: { note: "Not" } })).toThrow(/host field/);
    expect(make({ workflow, fields: { budget: "Bütçe" } })).toThrow(
      /options.values/
    );
    expect(
      make({ workflow, fields: { budget: "Bütçe" }, values: () => ({}) })
    ).not.toThrow();
  });

  test("reads the company's time zone, a function or the default", () => {
    const zoned = (
      timeZone: CaseFileServiceOptions["timeZone"] | "company"
    ) => {
      const w = openWorld({
        timeZone: timeZone === "company" ? undefined : timeZone,
      });
      if (timeZone === "company")
        initCompany(w.data, { id: newId(), name: "Acme", time_zone: "UTC" });
      w.cases.fileTypes.define("sales", PIPELINE);
      // 12 November 2026, 22:30 UTC: the 13th in Istanbul, the 12th in UTC.
      w.advance(15.5 * 3_600_000);
      return w.cases.files.save({ type: "sales", title: "Kombi" }).openedOn;
    };
    expect(zoned("UTC")).toBe("2026-11-12");
    expect(zoned(() => "Europe/Istanbul")).toBe("2026-11-13");
    expect(zoned("company")).toBe("2026-11-12");
    expect(zoned(undefined)).toBe("2026-11-13");
  });
});

describe("file types", () => {
  test("defines a type, its stage set in workflow and its row, and reads them back", () => {
    const w = openWorld();
    const type = w.cases.fileTypes.define("sales", PIPELINE);
    expect(type).toMatchObject({
      code: "sales",
      label: "Satış fırsatı",
      waitDays: 3,
      alertDays: 7,
      closeReasonRequired: true,
      version: 1,
      deletedAt: null,
    });
    expect(type.stages.map((stage) => [stage.key, stage.state])).toEqual([
      ["new", "open"],
      ["survey", "open"],
      ["quoted", "open"],
      ["waiting", "on_hold"],
      ["won", "done"],
      ["lost", "cancelled"],
    ]);
    expect(type.stages[1]?.tasks).toEqual([
      {
        title: "Keşif randevusu ver",
        description: "",
        dueDays: 2,
        assignee: "owner",
      },
    ]);
    expect(w.cases.fileTypes.get("sales")).toEqual(type);
    expect(
      w.workflow.listStageSets(AYSE, { workflow: "casefile.file" })
    ).toHaveLength(1);
    // A second definition changes both, the id kept by the code.
    const again = w.cases.fileTypes.define("sales", {
      ...PIPELINE,
      label: "Fırsat",
      stages: PIPELINE.stages.filter((stage) => stage.key !== "survey"),
    });
    expect(again.id).toBe(type.id);
    expect(again.version).toBe(2);
    expect(again.stages).toHaveLength(5);
    expect(w.cases.fileTypes.get("Bad Code")).toBeNull();
    expect(w.cases.fileTypes.get("other")).toBeNull();
  });

  test("reads a stage edited in workflow's own editor with a default for each fact it lacks", () => {
    const w = openWorld();
    const type = w.cases.fileTypes.define("sales", PIPELINE);
    const set = w.workflow
      .listStageSets(AYSE, { workflow: "casefile.file" })
      .find((each) => each.key === "sales");
    w.workflow.saveStageSet(AYSE, {
      workflow: "casefile.file",
      id: set?.id as string,
      version: set?.version as number,
      key: "sales",
      label: "Satış",
      stages: [
        { key: "new", label: "Yeni", state: "open" },
        {
          key: "odd",
          label: "Garip",
          state: "on_hold",
          attributes: {
            tone: 5,
            waitDays: -1,
            alertDays: 2.5,
            requiredFields: "party",
            requiredAttachments: [1, "quote"],
            tasks: [
              5,
              { title: "" },
              { title: "Ara", assignee: "none", dueDays: 2 },
              { title: "Yaz", assignee: { userId: "u1" }, description: "d" },
              { title: "Gör", assignee: "x", description: 3 },
            ],
            description: 3,
          },
        },
        {
          key: "late",
          label: "Geç",
          state: "done",
          attributes: { tone: "bogus", tasks: "x" },
        },
      ],
    });
    const [plain, odd, late] = w.cases.fileTypes.get("sales")?.stages ?? [];
    expect(plain).toMatchObject({
      tone: "neutral",
      waitDays: null,
      requiredFields: [],
      tasks: [],
      description: "",
    });
    expect(odd).toEqual({
      key: "odd",
      label: "Garip",
      state: "on_hold",
      order: expect.any(Number) as number,
      tone: "neutral",
      waitDays: null,
      alertDays: null,
      requiredFields: [],
      requiredAttachments: ["quote"],
      tasks: [
        { title: "Ara", description: "", dueDays: 2, assignee: "none" },
        {
          title: "Yaz",
          description: "d",
          dueDays: null,
          assignee: { userId: "u1" },
        },
        { title: "Gör", description: "", dueDays: null, assignee: "owner" },
      ],
      description: "",
    });
    expect(late).toMatchObject({ tone: "neutral", tasks: [] });
    expect(type.stages).toHaveLength(6);
  });

  test("lists the types in Turkish order of their labels", () => {
    const w = openWorld();
    for (const [code, label] of [
      ["d", "Deneme"],
      ["c", "Çağrı"],
      ["s", "satış"],
      ["i", "İade"],
    ] as const)
      w.cases.fileTypes.define(code, { label, stages: PIPELINE.stages });
    expect(w.cases.fileTypes.list().map((type) => type.label)).toEqual([
      "Çağrı",
      "Deneme",
      "İade",
      "satış",
    ]);
  });

  test("removes a type without files, and brings it back with its id when defined again", () => {
    const w = openWorld();
    const type = w.cases.fileTypes.define("sales", PIPELINE);
    w.cases.fileTypes.remove("sales");
    expect(w.cases.fileTypes.get("sales")).toBeNull();
    expect(w.cases.fileTypes.list()).toEqual([]);
    expect(
      w.workflow.listStageSets(AYSE, { workflow: "casefile.file" })
    ).toHaveLength(0);
    expect(refusal(() => w.cases.fileTypes.remove("sales"))).toEqual({
      code: "NOT_FOUND",
      reason: "typeNotFound",
    });
    const back = w.cases.fileTypes.define("sales", PIPELINE);
    expect(back.id).toBe(type.id);
    expect(back.deletedAt).toBeNull();
    // A set the user removed in workflow's own editor leaves only the row to remove.
    const set = w.workflow
      .listStageSets(AYSE, { workflow: "casefile.file" })
      .find((each) => each.key === "sales");
    w.workflow.removeStageSet(AYSE, {
      id: set?.id as string,
      version: set?.version as number,
    });
    expect(w.cases.fileTypes.get("sales")?.stages).toEqual([]);
    w.cases.fileTypes.remove("sales");
    expect(w.cases.fileTypes.get("sales")).toBeNull();
  });

  test("refuses to remove a type that has files, also in the bin", () => {
    const w = openWorld();
    w.cases.fileTypes.define("sales", PIPELINE);
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    w.cases.files.remove(file.id, file.version);
    w.advance(DAY);
    expect(refusal(() => w.cases.fileTypes.remove("sales"))).toEqual({
      code: "BLOCKED",
      reason: "typeInUse",
    });
  });

  test("needs a signed-in user", () => {
    const w = openWorld();
    const anonymous = w.cases.as(null);
    expect(
      refusal(() => anonymous.fileTypes.define("sales", PIPELINE))
    ).toEqual({
      code: "FORBIDDEN",
      reason: "noActor",
    });
    expect(refusal(() => w.cases.as(" ").fileTypes.list())).toEqual({
      code: "FORBIDDEN",
      reason: "noActor",
    });
  });
});
