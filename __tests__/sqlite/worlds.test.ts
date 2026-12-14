import { describe, expect, test } from "vitest";

import { FINAL_STATES } from "../../lib/index";
import type { CaseFile } from "../../lib/index";
import {
  ACCOUNT,
  DAY,
  MEHMET,
  openWorld,
  PIPELINE,
  WORK_ORDER,
} from "../support/case-file";
import type { World } from "../support/case-file";

/** A seeded generator (xorshift32), so a failing world can be run again. */
const rng = (seed: number) => {
  let state = seed >>> 0 || 1;
  return (): number => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4_294_967_296;
  };
};

const STAGES = PIPELINE.stages.map((stage) => stage.key);

/** What must hold after every step of a world. */
const checkWorld = (w: World): void => {
  const type = w.cases.fileTypes.get("sales");
  const stages = new Map(type?.stages.map((stage) => [stage.key, stage]));
  const files = w.cases.files.list({ limit: 500 }).items;
  for (const file of files) {
    const history = w.cases.files.history(file.id);
    const last = history.at(-1);
    // The file's row and workflow's ledger agree on where it is and since when.
    expect([file.state, file.stage]).toEqual([last?.toState, last?.toStage]);
    // A move writes the ledger's moment; a new file's row is written just before its first row.
    if (history.length > 1) expect(file.stageEnteredAt).toBe(last?.occurredAt);
    else expect(file.stageEnteredAt <= (last?.occurredAt as string)).toBe(true);
    expect(stages.get(file.stage as string)?.state).toBe(file.state);
    const final = FINAL_STATES.has(file.state);
    expect(file.actualDate !== null).toBe(final);
    if (!final) expect(file.closeReason).toBe("");
    if (file.conversion !== null) expect(file.state).toBe("done");
    // A stage's template task is never open twice.
    const titles = w.cases.files.tasks(file.id).map((task) => task.title);
    expect(new Set(titles).size).toBe(titles.length);
  }
  // Every file of the type is in one column.
  const board = w.cases.files.board("sales", { limit: 500 });
  expect(board.unstaged).toBe(0);
  expect(board.columns.reduce((sum, column) => sum + column.count, 0)).toBe(
    files.length
  );
  for (const column of board.columns)
    for (const card of column.cards) {
      const file = files.find((each) => each.id === card.id) as CaseFile;
      expect([file.stage, file.state]).toEqual([column.stage, column.state]);
      expect(card.waiting).toEqual(file.waiting);
    }
};

const runWorld = (seed: number, steps: number): number => {
  const r = rng(seed);
  const pick = <T>(list: readonly T[]): T =>
    list[Math.floor(r() * list.length)] as T;
  const w = openWorld();
  w.cases.fileTypes.define("sales", PIPELINE);
  const ids: string[] = [];
  let refused = 0;
  for (let step = 0; step < steps; step += 1) {
    const op = r();
    const id = ids.length === 0 ? "" : pick(ids);
    try {
      if (op < 0.2 || ids.length === 0)
        ids.push(
          w.cases.files.save({
            type: "sales",
            title: pick(["Kombi", "Klima", "Şofben"]),
            ...(r() < 0.5 ? { party: { ...ACCOUNT, name: "Acme" } } : {}),
            ...(r() < 0.5 ? { ownerUserId: pick(["ayse", "mehmet"]) } : {}),
          }).id
        );
      else if (op < 0.6)
        w.cases.files.move(id, pick(STAGES), {
          ...(r() < 0.5 ? { reason: pick(["Pahalı", "Döndü"]) } : {}),
          ...(r() < 0.5 ? { revisitDate: "2026-12-01" } : {}),
        });
      else if (op < 0.7)
        w.cases.files.convert(id, {
          ...(r() < 0.5 ? { target: WORK_ORDER, copyAttachments: true } : {}),
        });
      else if (op < 0.78)
        (r() < 0.2 ? w.cases.as(MEHMET) : w.cases).files.reopen(id, {
          reason: "Döndü",
        });
      else if (op < 0.84) w.attach({ type: "casefile.file", id }, "quote");
      else if (op < 0.9)
        w.cases.files.planStage(id, pick(STAGES), pick(["2026-11-20", null]));
      else if (op < 0.95) {
        const file = w.cases.files.get(id) as CaseFile;
        w.cases.files.save({
          id,
          version: file.version,
          ...(r() < 0.5
            ? { party: null }
            : { party: { ...ACCOUNT, name: "B" } }),
        });
      } else w.advance(pick([3_600_000, DAY, 4 * DAY]));
    } catch (error) {
      // A refusal writes nothing; the checks below see the world as it was.
      expect((error as { code?: string }).code).toMatch(/^[A-Z_]+$/);
      refused += 1;
    }
    checkWorld(w);
  }
  return refused;
};

describe("random worlds", () => {
  test(
    "keep the file, the ledger, the board and the tasks in step",
    { timeout: 60_000 },
    () => {
      let refused = 0;
      for (let seed = 1; seed <= 30; seed += 1)
        refused += runWorld(seed * 104_729, 50);
      // The worlds do hit refusals, and they stay rare enough to move the files around.
      expect(refused).toBeGreaterThan(50);
      expect(refused).toBeLessThan(1000);
    }
  );
});
