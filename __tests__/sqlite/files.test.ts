import { describe, expect, test } from "vitest";

import {
  ACCOUNT,
  DAY,
  MISSING,
  openWorld,
  PIPELINE,
  refusal,
} from "../support/case-file";

const setup = () => {
  const w = openWorld();
  w.cases.fileTypes.define("sales", PIPELINE);
  return w;
};

/** The fields of an `INVALID` refusal. */
const fieldsOf = (work: () => unknown): string[] => {
  try {
    work();
  } catch (error) {
    const caught = error as {
      code: string;
      fields: { field: string }[];
      details: { reason: string };
    };
    expect(caught.code).toBe("INVALID");
    expect(caught.details.reason).toBe("invalid");
    return caught.fields.map((each) => each.field);
  }
  throw new Error("expected a refusal");
};

describe("saving a file", () => {
  test("opens a new file in its type's first open stage, today, with the flow started", () => {
    const w = setup();
    const file = w.cases.files.save({
      type: "sales",
      title: "  Kombi değişimi ",
      reference: " R-1 ",
      party: { ...ACCOUNT, name: " Acme Ltd " },
      ownerUserId: "ayse",
      plannedDate: "2026-11-20",
      note: "Acil",
    });
    expect(file).toMatchObject({
      typeCode: "sales",
      title: "Kombi değişimi",
      reference: "R-1",
      party: { ...ACCOUNT, name: "Acme Ltd" },
      ownerUserId: "ayse",
      state: "open",
      stage: "new",
      openedOn: "2026-11-12",
      plannedDate: "2026-11-20",
      actualDate: null,
      revisitDate: null,
      closeReason: "",
      conversion: null,
      note: "Acil",
      waiting: { days: 0, waitDays: 3, alertDays: 7, tone: "neutral" },
      deletedAt: null,
      version: 1,
    });
    expect(
      w.cases.files
        .history(file.id)
        .map((record) => [record.toState, record.toStage])
    ).toEqual([["open", "new"]]);
    expect(w.cases.files.get(file.id)).toEqual(file);
  });

  test("starts in an open stage asked for, making its tasks", () => {
    const w = setup();
    const file = w.cases.files.save({
      type: "sales",
      title: "Kombi",
      stage: "survey",
      openedOn: "2026-11-01",
      ownerUserId: "mehmet",
    });
    expect(file.stage).toBe("survey");
    expect(file.openedOn).toBe("2026-11-01");
    expect(w.cases.files.tasks(file.id)).toMatchObject([
      {
        title: "Keşif randevusu ver",
        assigneeUserId: "mehmet",
        dueDate: "2026-11-14",
        createdBy: "ayse",
      },
    ]);
    expect(
      refusal(() =>
        w.cases.files.save({ type: "sales", title: "x", stage: "won" })
      )
    ).toEqual({ code: "NOT_FOUND", reason: "unknownStage" });
    expect(
      refusal(() =>
        w.cases.files.save({ type: "sales", title: "x", stage: "nope" })
      )
    ).toEqual({ code: "NOT_FOUND", reason: "unknownStage" });
  });

  test("refuses a new file's problems at once", () => {
    const w = setup();
    expect(
      fieldsOf(() =>
        w.cases.files.save({
          version: 1,
          title: "",
          reference: 5 as never,
          party: { type: "Bad", id: "x", name: "x" },
          ownerUserId: "",
          openedOn: null as never,
          plannedDate: "2026-02-30",
          note: "x".repeat(4001),
          bogus: 1,
        } as never)
      ).sort()
    ).toEqual(
      [
        "bogus",
        "version",
        "type",
        "title",
        "reference",
        "party",
        "ownerUserId",
        "openedOn",
        "plannedDate",
        "note",
      ].sort()
    );
    expect(fieldsOf(() => w.cases.files.save({ type: "sales" }))).toEqual([
      "title",
    ]);
    // One sentence per field, however many rules it breaks.
    expect(
      fieldsOf(() => w.cases.files.save({ type: 5, title: 5 } as never))
    ).toEqual(["type", "title"]);
    expect(
      fieldsOf(() =>
        w.cases.files.save({
          type: "sales",
          title: "x",
          party: { ...ACCOUNT, id: "x", name: "y" },
        })
      )
    ).toEqual(["party"]);
    expect(
      fieldsOf(() =>
        w.cases.files.save({
          type: "sales",
          title: "x",
          party: { ...ACCOUNT, name: "x".repeat(201) },
        })
      )
    ).toEqual(["party.name"]);
    expect(
      fieldsOf(() =>
        w.cases.files.save({
          type: "sales",
          title: "x",
          party: ACCOUNT as never,
        })
      )
    ).toEqual(["party.name"]);
    expect(fieldsOf(() => w.cases.files.save(null as never))).toEqual([
      "input",
      "type",
      "title",
    ]);
    expect(
      refusal(() => w.cases.files.save({ type: "other", title: "x" }))
    ).toEqual({ code: "NOT_FOUND", reason: "typeNotFound" });
  });

  test("changes the fields a change names, under the version", () => {
    const w = setup();
    const file = w.cases.files.save({
      type: "sales",
      title: "Kombi",
      party: { ...ACCOUNT, name: "Acme" },
    });
    w.advance(DAY);
    const changed = w.cases.files.save({
      id: file.id,
      version: file.version,
      type: "sales",
      party: null,
      ownerUserId: null,
      revisitDate: "2026-12-01",
      actualDate: null,
      plannedDate: null,
    });
    expect(changed).toMatchObject({
      title: "Kombi",
      party: null,
      revisitDate: "2026-12-01",
      version: 2,
    });
    expect(
      refusal(() =>
        w.cases.files.save({ id: file.id, version: 1, title: "Eski" })
      )
    ).toEqual({ code: "VERSION_CONFLICT", reason: undefined });
    expect(
      fieldsOf(() =>
        w.cases.files.save({
          id: file.id,
          type: "other",
          stage: "won",
          title: "",
        })
      ).sort()
    ).toEqual(["stage", "title", "type", "version"]);
    expect(
      refusal(() => w.cases.files.save({ id: MISSING, version: 1, title: "x" }))
    ).toEqual({ code: "NOT_FOUND", reason: "notFound" });
    // A malformed id is no file's: the save is read as a new file's.
    expect(fieldsOf(() => w.cases.files.save({ id: "x" }))).toEqual([
      "id",
      "type",
      "title",
    ]);
  });
});

describe("reading files", () => {
  test("gets a file by id, null for anything else", () => {
    const w = setup();
    expect(w.cases.files.get(MISSING)).toBeNull();
    expect(w.cases.files.get("x")).toBeNull();
    expect(w.cases.files.get(5 as never)).toBeNull();
  });

  test("lists by type, state, stage, owner, party, words and the bin, newest first", () => {
    const w = setup();
    w.cases.fileTypes.define("service", { stages: PIPELINE.stages });
    const a = w.cases.files.save({
      type: "sales",
      title: "Kombi bakımı",
      party: { ...ACCOUNT, name: "Acme Isı" },
      ownerUserId: "ayse",
    });
    const b = w.cases.files.save({
      type: "sales",
      title: "Klima montajı",
      reference: "R-9",
    });
    const c = w.cases.files.save({ type: "service", title: "Şofben" });
    const ids = (query: Parameters<typeof w.cases.files.list>[0]) =>
      w.cases.files.list(query).items.map((file) => file.id);
    expect(ids({})).toEqual([c.id, b.id, a.id]);
    expect(w.cases.files.list().total).toBe(3);
    expect(ids({ type: "sales" })).toEqual([b.id, a.id]);
    expect(ids({ state: "open", stage: "new" })).toEqual([c.id, b.id, a.id]);
    expect(ids({ ownerUserId: "ayse" })).toEqual([a.id]);
    expect(ids({ ownerUserId: null })).toEqual([c.id, b.id]);
    expect(ids({ party: ACCOUNT })).toEqual([a.id]);
    expect(ids({ search: "acme ISI" })).toEqual([a.id]);
    expect(ids({ search: "r 9" })).toEqual([b.id]);
    expect(ids({ search: "şofben" })).toEqual([c.id]);
    expect(ids({ limit: 1, offset: 1 })).toEqual([b.id]);
    expect(w.cases.files.list({ limit: 1 }).total).toBe(3);
    w.cases.files.remove(b.id, b.version);
    expect(ids({})).toEqual([c.id, a.id]);
    expect(ids({ deleted: "only" })).toEqual([b.id]);
    expect(ids({ deleted: "exclude" })).toEqual([c.id, a.id]);
    // A removed type's files are still listed by its code.
    w.cases.files.remove(c.id, c.version);
    w.cases.fileTypes.define("gone", { stages: PIPELINE.stages });
    w.cases.fileTypes.remove("gone");
    expect(ids({ type: "gone" })).toEqual([]);
    expect(
      fieldsOf(() =>
        w.cases.files.list({
          state: "nope" as never,
          deleted: "all" as never,
          limit: 0,
          offset: -1,
          party: { type: "x", id: "y" },
          bogus: 1,
        } as never)
      ).sort()
    ).toEqual(["bogus", "deleted", "limit", "offset", "party", "state"]);
    expect(refusal(() => w.cases.files.list({ type: "other" }))).toEqual({
      code: "NOT_FOUND",
      reason: "typeNotFound",
    });
  });
});

describe("the bin", () => {
  test("removes and restores a file under its version", () => {
    const w = setup();
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    const removed = w.cases.files.remove(file.id, file.version);
    expect(removed.deletedAt).not.toBeNull();
    expect(w.cases.files.get(file.id)).toBeNull();
    expect(refusal(() => w.cases.files.remove(file.id, 2))).toEqual({
      code: "NOT_FOUND",
      reason: "notFound",
    });
    const restored = w.cases.files.restore(file.id, removed.version);
    expect(restored.deletedAt).toBeNull();
    expect(refusal(() => w.cases.files.restore(file.id, 3))).toEqual({
      code: "NOT_FOUND",
      reason: "notFound",
    });
    expect(refusal(() => w.cases.files.restore("x", 1))).toEqual({
      code: "NOT_FOUND",
      reason: "notFound",
    });
  });
});
