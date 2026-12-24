import { describe, expect, test } from "vitest";

import type { CaseFileBlocker } from "../../lib/index";
import { createCaseFileService } from "../../lib/sqlite";
import {
  ACCOUNT,
  DAY,
  MEHMET,
  MISSING,
  openWorld,
  PIPELINE,
  refusal,
  WORK_ORDER,
} from "../support/case-file";
import type { World, WorldOptions } from "../support/case-file";

const setup = (options: WorldOptions = {}) => {
  const w = openWorld(options);
  w.cases.fileTypes.define("sales", PIPELINE);
  const file = w.cases.files.save({
    type: "sales",
    title: "Kombi",
    ownerUserId: "ayse",
  });
  return { ...w, file };
};

const asFile = (id: string) => ({ type: "casefile.file", id });

/** The blockers of a `BLOCKED` refusal. */
const blockersOf = (work: () => unknown): CaseFileBlocker[] => {
  try {
    work();
  } catch (error) {
    const caught = error as {
      code: string;
      details: { reason: string; blockers: CaseFileBlocker[] };
      fields: { field: string }[];
    };
    expect(caught.code).toBe("BLOCKED");
    expect(caught.details.reason).toBe("blocked");
    expect(caught.fields.map((f) => f.field)).toEqual(
      caught.details.blockers.map((b) => b.key)
    );
    return caught.details.blockers;
  }
  throw new Error("expected a refusal");
};

/** A service on the same file without the ports. */
const bare = (w: World) =>
  createCaseFileService(w.data, { workflow: () => w.workflow });

describe("moving a file", () => {
  test("moves inside its state, writing the ledger and the entry moment, making the stage's tasks once", () => {
    const { cases, file, advance } = setup();
    advance(DAY);
    const moved = cases.files.move(file.id, "survey");
    expect(moved).toMatchObject({ state: "open", stage: "survey", version: 2 });
    expect(moved.stageEnteredAt).not.toBe(file.stageEnteredAt);
    expect(cases.files.tasks(file.id)).toHaveLength(1);
    cases.files.move(file.id, "new");
    cases.files.move(file.id, "survey");
    // The task of the same title is still open: none is made twice.
    expect(cases.files.tasks(file.id)).toHaveLength(1);
    expect(
      cases.files.history(file.id).map((record) => record.toStage)
    ).toEqual(["new", "survey", "new", "survey"]);
    expect(refusal(() => cases.files.move(file.id, "survey"))).toMatchObject({
      code: "WRONG_STATUS",
    });
  });

  test("refuses a stage the type lacks, a stale version and a missing file", () => {
    const { cases, file } = setup();
    expect(refusal(() => cases.files.move(file.id, "nope"))).toEqual({
      code: "NOT_FOUND",
      reason: "unknownStage",
    });
    expect(
      refusal(() => cases.files.move(file.id, "survey", { version: 9 }))
    ).toMatchObject({ code: "VERSION_CONFLICT" });
    expect(refusal(() => cases.files.move(MISSING, "survey"))).toEqual({
      code: "NOT_FOUND",
      reason: "notFound",
    });
    expect(
      refusal(() =>
        cases.files.move(file.id, "survey", {
          reason: 5,
          revisitDate: "x",
          bogus: 1,
        } as never)
      )
    ).toEqual({ code: "INVALID", reason: "invalid" });
  });

  test("asks for the fields and attachments a stage needs, then lets the file in", () => {
    const w = setup();
    const { cases, file } = w;
    expect(blockersOf(() => cases.files.move(file.id, "quoted"))).toEqual([
      {
        kind: "field",
        key: "party",
        message: "“Kişi” alanı boş. Doldurup yeniden deneyin.",
      },
      {
        kind: "attachment",
        key: "quote",
        message: "“quote” türünde ek yok. Eki ekleyip yeniden deneyin.",
      },
    ]);
    const withParty = cases.files.save({
      id: file.id,
      version: file.version,
      party: { ...ACCOUNT, name: "Acme" },
    });
    // A removed attachment does not count.
    const removed = w.attach(asFile(file.id), "quote");
    w.attachments.removeDocument({ documentId: removed, version: 1 });
    expect(
      blockersOf(() => cases.files.move(file.id, "quoted")).map((b) => b.key)
    ).toEqual(["quote"]);
    // Nor does one written down before its file is there.
    w.attachments.createDocument({
      entity: asFile(file.id),
      category: "quote",
      title: "Teklif",
    });
    expect(
      blockersOf(() => cases.files.move(file.id, "quoted")).map((b) => b.key)
    ).toEqual(["quote"]);
    w.attach(asFile(file.id), "quote");
    expect(cases.files.move(file.id, "quoted").version).toBe(
      withParty.version + 1
    );
  });

  test("reads each of the file's own fields a stage asks for", () => {
    const w = openWorld();
    w.cases.fileTypes.define("sales", {
      stages: [
        { key: "new", label: "Yeni" },
        {
          key: "full",
          label: "Tam",
          requiredFields: [
            "reference",
            "party",
            "owner",
            "plannedDate",
            "revisitDate",
            "note",
          ],
        },
      ],
    });
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    expect(
      blockersOf(() => w.cases.files.move(file.id, "full")).map((b) => b.key)
    ).toEqual([
      "reference",
      "party",
      "owner",
      "plannedDate",
      "revisitDate",
      "note",
    ]);
    const filled = w.cases.files.save({
      id: file.id,
      version: file.version,
      reference: "R-1",
      party: { ...ACCOUNT, name: "Acme" },
      ownerUserId: "ayse",
      plannedDate: "2026-11-20",
      note: "Acil",
    });
    expect(
      blockersOf(() => w.cases.files.move(file.id, "full")).map((b) => b.key)
    ).toEqual(["revisitDate"]);
    // The move's own revisit day counts, before it is written.
    expect(
      w.cases.files.move(file.id, "full", {
        revisitDate: "2026-12-01",
        version: filled.version,
      }).revisitDate
    ).toBe("2026-12-01");
  });

  test("asks the host for its field's value and names it by the host's label", () => {
    let budget: unknown = null;
    const w = openWorld({
      fields: { budget: "Bütçe", toString: "Metin" },
      values: () => ({ budget }) as never,
    });
    w.cases.fileTypes.define("sales", {
      stages: [
        { key: "new", label: "Yeni" },
        { key: "priced", label: "Fiyatlı", requiredFields: ["budget"] },
        { key: "texted", label: "Metinli", requiredFields: ["toString"] },
      ],
    });
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    expect(blockersOf(() => w.cases.files.move(file.id, "priced"))).toEqual([
      {
        kind: "field",
        key: "budget",
        message: "“Bütçe” alanı boş. Doldurup yeniden deneyin.",
      },
    ]);
    // `toString` is not the host's value: an object's own function never fills the field.
    expect(
      blockersOf(() => w.cases.files.move(file.id, "texted")).map((b) => b.key)
    ).toEqual(["toString"]);
    budget = 1000;
    expect(w.cases.files.move(file.id, "priced").stage).toBe("priced");
  });

  test("puts a file on hold with its revisit day and takes it up again", () => {
    const { cases, file } = setup();
    // The flow's own condition: workflow's `blocked`, the revisit day missing.
    expect(refusal(() => cases.files.move(file.id, "waiting"))).toEqual({
      code: "BLOCKED",
      reason: "blocked",
    });
    const held = cases.files.move(file.id, "waiting", {
      revisitDate: "2026-12-01",
      reason: "Bütçe yok",
    });
    expect(held).toMatchObject({
      state: "on_hold",
      stage: "waiting",
      revisitDate: "2026-12-01",
      actualDate: null,
    });
    const back = cases.files.move(file.id, "new");
    expect(back.state).toBe("open");
    expect(
      cases.files.history(file.id).map((record) => record.transition)
    ).toEqual([null, "hold", "resume"]);
  });

  test("asks a reason to lose a file when the type says, and closes it with the day", () => {
    const { cases, file, advance } = setup();
    expect(refusal(() => cases.files.move(file.id, "lost"))).toEqual({
      code: "INVALID",
      reason: "reasonRequired",
    });
    advance(DAY);
    const lost = cases.files.move(file.id, "lost", { reason: "Pahalı" });
    expect(lost).toMatchObject({
      state: "cancelled",
      actualDate: "2026-11-13",
      closeReason: "Pahalı",
      waiting: { tone: "neutral" },
    });
    // Reopening by a move needs the permission (workflow's `blocked`) and a reason.
    expect(
      refusal(() =>
        cases.as(MEHMET).files.move(file.id, "new", { reason: "x" })
      )
    ).toEqual({ code: "BLOCKED", reason: "blocked" });
    const open = cases.files.move(file.id, "new", { reason: "Döndü" });
    expect(open).toMatchObject({
      state: "open",
      actualDate: null,
      closeReason: "",
    });
  });

  test("refuses a stage's tasks or attachments without their ports", () => {
    const w = setup();
    const ports = bare(w);
    expect(refusal(() => ports.files.move(w.file.id, "survey"))).toEqual({
      code: "BLOCKED",
      reason: "tasksUnavailable",
    });
    expect(refusal(() => ports.files.move(w.file.id, "quoted"))).toEqual({
      code: "BLOCKED",
      reason: "attachmentsUnavailable",
    });
    expect(refusal(() => ports.files.tasks(w.file.id))).toEqual({
      code: "BLOCKED",
      reason: "tasksUnavailable",
    });
    expect(
      refusal(() => ports.files.addTask(w.file.id, { title: "Ara" }))
    ).toEqual({ code: "BLOCKED", reason: "tasksUnavailable" });
    expect(refusal(() => ports.files.attachments(w.file.id))).toEqual({
      code: "BLOCKED",
      reason: "attachmentsUnavailable",
    });
    expect(
      refusal(() => ports.files.convert(w.file.id, { copyAttachments: true }))
    ).toEqual({ code: "BLOCKED", reason: "attachmentsUnavailable" });
  });

  test("gives a stage task to nobody, to a named user or to the owner", () => {
    const w = openWorld();
    w.cases.fileTypes.define("sales", {
      stages: [
        { key: "new", label: "Yeni" },
        {
          key: "call",
          label: "Ara",
          tasks: [
            { title: "Ara", assignee: "none" },
            { title: "Yaz", assignee: { userId: "mehmet" }, dueDays: 0 },
            { title: "Gör" },
          ],
        },
      ],
    });
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    w.cases.files.move(file.id, "call");
    expect(
      w.cases.files
        .tasks(file.id)
        .map((task) => [task.title, task.assigneeUserId, task.dueDate])
        .sort()
    ).toEqual([
      ["Ara", null, null],
      ["Gör", null, null],
      ["Yaz", "mehmet", "2026-11-12"],
    ]);
  });
});

describe("closing a file with a link to its record", () => {
  test("enters the first done stage with the record, copying the attachments when asked", () => {
    const w = setup();
    const { cases, file } = w;
    w.attach(asFile(file.id), "photo");
    const result = cases.files.convert(file.id, {
      target: WORK_ORDER,
      copyAttachments: true,
      reason: "Kazanıldı",
    });
    expect(result.target).toEqual(WORK_ORDER);
    expect(result.attachmentsCopied).toBe(1);
    expect(result.file).toMatchObject({
      state: "done",
      stage: "won",
      closeReason: "Kazanıldı",
      actualDate: "2026-11-12",
      conversion: { target: WORK_ORDER },
    });
    expect(w.attachments.listDocuments({ entity: WORK_ORDER })).toHaveLength(1);
    expect(refusal(() => cases.files.convert(file.id))).toEqual({
      code: "WRONG_STATUS",
      reason: "alreadyConverted",
    });
    // Reopened, it is no record's any more and may be converted again.
    const reopened = cases.files.reopen(file.id, { reason: "İptal edildi" });
    expect(reopened).toMatchObject({ conversion: null, state: "open" });
    const again = cases.files.convert(file.id, { copyAttachments: true });
    expect(again.attachmentsCopied).toBe(0);
    expect(again.file.conversion).toMatchObject({ target: null });
  });

  test("enters a done stage asked for, and refuses another", () => {
    const w = openWorld();
    w.cases.fileTypes.define("sales", {
      stages: [
        { key: "new", label: "Yeni" },
        { key: "lost", label: "Kayıp", state: "cancelled" },
        { key: "won", label: "Kazanıldı", state: "done" },
        { key: "sold", label: "Satıldı", state: "done" },
      ],
    });
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    expect(
      refusal(() => w.cases.files.convert(file.id, { stage: "new" }))
    ).toEqual({
      code: "NOT_FOUND",
      reason: "unknownStage",
    });
    expect(
      w.cases.files.convert(file.id, { stage: "sold", version: 1 }).file.stage
    ).toBe("sold");
  });

  test("refuses a file that is not open or on hold, or a stage it may not enter", () => {
    const w = openWorld();
    w.cases.fileTypes.define("sales", {
      stages: [
        { key: "new", label: "Yeni" },
        { key: "lost", label: "Kayıp", state: "cancelled" },
        {
          key: "won",
          label: "Kazanıldı",
          state: "done",
          requiredFields: ["note"],
        },
      ],
    });
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    expect(blockersOf(() => w.cases.files.convert(file.id))).toEqual([
      {
        kind: "field",
        key: "note",
        message: "“Not” alanı boş. Doldurup yeniden deneyin.",
      },
    ]);
    w.cases.files.move(file.id, "lost");
    try {
      w.cases.files.convert(file.id);
      throw new Error("expected a refusal");
    } catch (error) {
      expect(error).toMatchObject({
        code: "WRONG_STATUS",
        message:
          "Bu dosya şu an kayda bağlanamaz: Dosya İptal durumunda; bu adım yalnız açık ya da beklemedeki dosyada yapılır.",
        details: {
          reason: "notConvertible",
          blockers: [{ kind: "state", key: "cancelled" }],
        },
      });
    }
  });

  test("closes a type without a done stage in the done state alone", () => {
    const w = openWorld();
    w.cases.fileTypes.define("sales", {
      stages: [{ key: "new", label: "Yeni" }],
    });
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    const done = w.cases.files.convert(file.id, { target: WORK_ORDER });
    expect(done.file).toMatchObject({ state: "done", stage: null });
    expect(
      refusal(() =>
        w.cases.files.convert(file.id, {
          target: { type: "x", id: "y" },
        } as never)
      )
    ).toEqual({ code: "INVALID", reason: "invalid" });
  });
});

describe("reopening a file", () => {
  test("goes back to the first open stage or the one asked for, with a reason", () => {
    const { cases, file } = setup();
    cases.files.move(file.id, "lost", { reason: "Pahalı" });
    expect(refusal(() => cases.files.reopen(file.id, { reason: "" }))).toEqual({
      code: "INVALID",
      reason: "invalid",
    });
    expect(
      refusal(() => cases.files.reopen(file.id, { reason: "x", stage: "won" }))
    ).toEqual({ code: "NOT_FOUND", reason: "unknownStage" });
    expect(
      refusal(() => cases.as(MEHMET).files.reopen(file.id, { reason: "x" }))
    ).toEqual({ code: "BLOCKED", reason: "blocked" });
    expect(
      blockersOf(() =>
        cases.files.reopen(file.id, { reason: "x", stage: "quoted" })
      ).map((b) => b.key)
    ).toEqual(["party", "quote"]);
    const open = cases.files.reopen(file.id, {
      reason: "Döndü",
      stage: "survey",
      version: 2,
    });
    expect(open).toMatchObject({ state: "open", stage: "survey" });
    expect(cases.files.tasks(file.id)).toHaveLength(1);
  });

  test("reopens a type without open stages in the open state alone", () => {
    const w = openWorld();
    w.cases.fileTypes.define("sales", PIPELINE);
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    w.cases.files.move(file.id, "won");
    // The type's open stages are taken out after the file was closed.
    w.cases.fileTypes.define("sales", {
      stages: [
        { key: "first", label: "İlk", state: "on_hold" },
        { key: "won", label: "Kazanıldı", state: "done" },
        { key: "new", label: "Yeni" },
      ],
    });
    w.cases.fileTypes.define("sales", {
      stages: [
        { key: "won", label: "Kazanıldı", state: "done" },
        { key: "new", label: "Yeni" },
      ],
    });
    expect(w.cases.files.reopen(file.id, { reason: "Döndü" }).stage).toBe(
      "new"
    );
  });
});

describe("the board", () => {
  test("shows a column per stage with its cards, the longest waiting first, their colours and lateness", () => {
    const w = setup();
    const { cases, file } = w;
    w.advance(5 * DAY);
    const late = cases.files.save({
      type: "sales",
      title: "Klima",
      plannedDate: "2026-11-15",
      ownerUserId: "mehmet",
    });
    w.attach(asFile(late.id), "photo");
    const won = cases.files.save({ type: "sales", title: "Şofben" });
    cases.files.move(won.id, "won");
    w.advance(5 * DAY);
    const board = cases.files.board("sales");
    expect(board.type).toEqual({ code: "sales", label: "Satış fırsatı" });
    expect(board.unstaged).toBe(0);
    expect(board.columns.map((column) => [column.stage, column.count])).toEqual(
      [
        ["new", 2],
        ["survey", 0],
        ["quoted", 0],
        ["waiting", 0],
        ["won", 1],
        ["lost", 0],
      ]
    );
    const [first, second] = board.columns[0]?.cards ?? [];
    expect(first).toMatchObject({
      id: file.id,
      late: false,
      attachments: 0,
      waiting: { days: 10, tone: "danger" },
    });
    expect(second).toMatchObject({
      id: late.id,
      late: true,
      attachments: 1,
      waiting: { days: 5, tone: "warning" },
    });
    expect(board.columns[4]).toMatchObject({
      final: true,
      tone: "success",
      cards: [{ id: won.id, late: false, waiting: { tone: "neutral" } }],
    });
    const mine = cases.files.board("sales", {
      ownerUserId: "mehmet",
      includeClosed: false,
      limit: 1,
      search: "klima",
    });
    expect(mine.columns[0]?.cards.map((card) => card.id)).toEqual([late.id]);
    expect(mine.columns[4]).toMatchObject({ count: 0, cards: [] });
    const nobody = cases.files.board("sales", {
      ownerUserId: null,
      includeClosed: false,
    });
    expect(nobody.columns[4]).toMatchObject({ count: 1, cards: [] });
    expect(nobody.columns[0]?.count).toBe(0);
    // Without the attachments port a card does not know its attachments.
    expect(
      bare(w).files.board("sales").columns[0]?.cards[0]?.attachments
    ).toBeNull();
    // An empty board asks for no counts.
    w.cases.fileTypes.define("empty", PIPELINE);
    expect(cases.files.board("empty").columns.every((c) => c.count === 0)).toBe(
      true
    );
    expect(refusal(() => cases.files.board("other"))).toEqual({
      code: "NOT_FOUND",
      reason: "typeNotFound",
    });
    expect(
      refusal(() =>
        cases.files.board("sales", { limit: 0, includeClosed: "y" } as never)
      )
    ).toEqual({ code: "INVALID", reason: "invalid" });
  });
});

describe("planned and actual stages", () => {
  test("plans a stage's day, shows the timeline and clears the plan", () => {
    const w = setup();
    const { cases, file } = w;
    cases.files.planStage(file.id, "survey", "2026-11-13");
    cases.files.planStage(file.id, "quoted", "2026-11-14");
    cases.files.planStage(file.id, "quoted", "2026-11-20");
    w.advance(2 * DAY);
    cases.files.move(file.id, "survey");
    w.advance(DAY);
    cases.files.move(file.id, "new");
    const timeline = cases.files.timeline(file.id);
    expect(timeline[0]).toMatchObject({
      stage: "new",
      plannedDate: null,
      current: true,
      leftAt: null,
      late: false,
    });
    expect(timeline[1]).toMatchObject({
      stage: "survey",
      plannedDate: "2026-11-13",
      current: false,
      late: true,
    });
    expect(timeline[1]?.enteredAt).not.toBeNull();
    expect(timeline[1]?.leftAt).not.toBeNull();
    expect(timeline[2]).toMatchObject({
      stage: "quoted",
      plannedDate: "2026-11-20",
      enteredAt: null,
      late: false,
    });
    w.advance(10 * DAY);
    expect(cases.files.timeline(file.id)[2]?.late).toBe(true);
    // Cleared, then planned again: the same row comes back from the bin.
    cases.files.planStage(file.id, "quoted", null);
    cases.files.planStage(file.id, "quoted", null);
    expect(cases.files.timeline(file.id)[2]?.plannedDate).toBeNull();
    cases.files.planStage(file.id, "quoted", "2026-12-31");
    expect(cases.files.timeline(file.id)[2]?.plannedDate).toBe("2026-12-31");
    expect(
      w.db
        .prepare(
          "SELECT count(*) AS n FROM casefile_stage_plan WHERE stage = 'quoted'"
        )
        .get()
    ).toEqual({ n: 1 });
    expect(
      refusal(() => cases.files.planStage(file.id, "nope", "2026-12-31"))
    ).toEqual({ code: "NOT_FOUND", reason: "unknownStage" });
    expect(
      refusal(() => cases.files.planStage(file.id, "quoted", "2026-02-30"))
    ).toEqual({ code: "INVALID", reason: "invalid" });
    expect(
      refusal(() =>
        cases.files.planStage(file.id, "quoted", undefined as never)
      )
    ).toEqual({ code: "INVALID", reason: "invalid" });
    expect(refusal(() => cases.files.timeline(MISSING))).toEqual({
      code: "NOT_FOUND",
      reason: "notFound",
    });
  });
});

describe("tasks and attachments", () => {
  test("adds a task by hand for the owner or another user, and lists them by status", () => {
    const { cases, file, tasks } = setup();
    const mine = cases.files.addTask(file.id, {
      title: " Ara ",
      description: "Fiyat sor",
      dueDate: "2026-11-15",
    });
    expect(mine).toMatchObject({
      title: "Ara",
      description: "Fiyat sor",
      assigneeUserId: "ayse",
      dueDate: "2026-11-15",
      target: asFile(file.id),
      status: "open",
    });
    const nobody = cases.files.addTask(file.id, {
      title: "Yaz",
      assigneeUserId: null,
    });
    expect(nobody.assigneeUserId).toBeNull();
    expect(nobody.dueDate).toBeNull();
    tasks.apply({
      tasks: [
        {
          op: "update",
          id: nobody.id,
          version: nobody.version,
          patch: { status: "done", closedAt: "2026-11-12T08:00:00.000Z" },
        },
      ],
    });
    expect(cases.files.tasks(file.id).map((task) => task.title)).toEqual([
      "Ara",
    ]);
    expect(cases.files.tasks(file.id, "done")).toHaveLength(1);
    expect(cases.files.tasks(file.id, "all")).toHaveLength(2);
    expect(refusal(() => cases.files.tasks(file.id, "bogus" as never))).toEqual(
      { code: "INVALID", reason: "invalid" }
    );
    expect(refusal(() => cases.files.addTask(file.id, { title: "" }))).toEqual({
      code: "INVALID",
      reason: "invalid",
    });
    expect(refusal(() => cases.files.addTask(MISSING, { title: "x" }))).toEqual(
      {
        code: "NOT_FOUND",
        reason: "notFound",
      }
    );
  });

  test("lists a file's attachments", () => {
    const w = setup();
    w.attach(asFile(w.file.id), "quote");
    expect(
      w.cases.files.attachments(w.file.id).map((doc) => doc.category)
    ).toEqual(["quote"]);
    expect(refusal(() => w.cases.files.history(MISSING))).toEqual({
      code: "NOT_FOUND",
      reason: "notFound",
    });
  });
});
