import { describe, expect, test } from "vitest";

import { createCaseFileService } from "../../lib/sqlite";
import {
  AYSE,
  MISSING,
  openWorld,
  PIPELINE,
  refusal,
} from "../support/case-file";
import type { World } from "../support/case-file";

/** Replaces the type's stage set through workflow's own editor, without the type's checks. */
const editSet = (
  w: World,
  stages: { key: string; label: string; state: string }[]
): void => {
  const set = w.workflow
    .listStageSets(AYSE, { workflow: "casefile.file" })
    .find((each) => each.key === "sales");
  w.workflow.saveStageSet(AYSE, {
    workflow: "casefile.file",
    id: set?.id as string,
    version: set?.version as number,
    key: "sales",
    label: "Satış",
    stages,
  });
};

describe("edges", () => {
  test("takes the workflow service itself as well as a function", () => {
    const w = openWorld();
    const direct = createCaseFileService(w.data, { workflow: w.workflow });
    direct.fileTypes.define("sales", {
      stages: [{ key: "new", label: "Yeni" }],
    });
    expect(direct.fileTypes.list()).toHaveLength(1);
    // The owner's adapter reads no file that is not there.
    expect(w.cases.subject.read(MISSING)).toBeNull();
  });

  test("refuses ids and codes that are not text", () => {
    const w = openWorld();
    w.cases.fileTypes.define("sales", PIPELINE);
    expect(refusal(() => w.cases.files.board(5 as never))).toEqual({
      code: "NOT_FOUND",
      reason: "typeNotFound",
    });
    expect(refusal(() => w.cases.files.move(5 as never, "new"))).toEqual({
      code: "NOT_FOUND",
      reason: "notFound",
    });
  });

  test("names a host field it no longer knows by its key", () => {
    const w = openWorld({ fields: { budget: "Bütçe" }, values: () => ({}) });
    w.cases.fileTypes.define("sales", {
      stages: [
        { key: "new", label: "Yeni" },
        { key: "priced", label: "Fiyatlı", requiredFields: ["budget"] },
      ],
    });
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    const other = createCaseFileService(w.data, { workflow: () => w.workflow });
    try {
      other.files.move(file.id, "priced");
      throw new Error("expected a refusal");
    } catch (error) {
      expect(error).toMatchObject({
        code: "BLOCKED",
        details: {
          blockers: [
            {
              kind: "field",
              key: "budget",
              message: "“budget” alanı boş. Doldurup yeniden deneyin.",
            },
          ],
        },
      });
    }
  });

  test("lists a type whose stage set was taken out with no stages, and opens and reopens files where the set has no open stage", () => {
    const w = openWorld();
    w.cases.fileTypes.define("sales", PIPELINE);
    w.cases.fileTypes.define("other", PIPELINE);
    const file = w.cases.files.save({ type: "sales", title: "Kombi" });
    w.cases.files.move(file.id, "won");
    editSet(w, [{ key: "won", label: "Kazanıldı", state: "done" }]);
    const reopened = w.cases.files.reopen(file.id, { reason: "Döndü" });
    expect(reopened).toMatchObject({ state: "open", stage: null });
    const fresh = w.cases.files.save({ type: "sales", title: "Klima" });
    expect(fresh).toMatchObject({ state: "open", stage: null });
    const board = w.cases.files.board("sales");
    expect(board.unstaged).toBe(2);
    const set = w.workflow
      .listStageSets(AYSE, { workflow: "casefile.file" })
      .find((each) => each.key === "other");
    w.workflow.removeStageSet(AYSE, {
      id: set?.id as string,
      version: set?.version as number,
    });
    expect(
      w.cases.fileTypes.list().map((type) => [type.code, type.stages.length])
    ).toEqual([
      ["other", 0],
      ["sales", 1],
    ]);
  });

  test(
    "counts a big board's attachments in parts, and reads a port that leaves out the records without any",
    { timeout: 60_000 },
    () => {
      const w = openWorld();
      w.cases.fileTypes.define("sales", {
        stages: [
          { key: "a", label: "A" },
          { key: "b", label: "B" },
          { key: "c", label: "C" },
        ],
      });
      for (let index = 0; index < 1_050; index += 1)
        w.cases.files.save({
          type: "sales",
          title: `Dosya ${String(index)}`,
          stage: ["a", "b", "c"][index % 3] as string,
        });
      const first = w.cases.files.list({ limit: 1 }).items[0];
      w.attach({ type: "casefile.file", id: first?.id as string }, "quote");
      const board = w.cases.files.board("sales", { limit: 500 });
      const cards = board.columns.flatMap((column) => column.cards);
      expect(cards).toHaveLength(1_050);
      expect(cards.filter((card) => card.attachments === 1)).toHaveLength(1);
      expect(cards.every((card) => card.attachments !== null)).toBe(true);
      const sizes: number[] = [];
      const sparse = createCaseFileService(w.data, {
        workflow: () => w.workflow,
        attachments: {
          ...w.attachments,
          countDocuments: (input) => {
            sizes.push(input.ids.length);
            return {};
          },
        },
      });
      const counted = sparse.files.board("sales", { limit: 500 });
      expect(sizes).toEqual([500, 500, 50]);
      expect(
        counted.columns
          .flatMap((column) => column.cards)
          .every((card) => card.attachments === 0)
      ).toBe(true);
    }
  );
});
