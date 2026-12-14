import { describe, expect, test } from "vitest";

import {
  CASE_FILE_PERMISSIONS,
  CASE_FILE_REFUSAL_CODES,
  CASE_FILE_REOPEN_PERMISSION,
  CASE_FILE_TEXTS,
  CASE_FILE_WORKFLOW,
  CaseFileError,
  caseFileError,
  createCaseFileWorkflow,
  dayOf,
  fillText,
  isCaseFileError,
  mergeCaseFileTexts,
  reviveCaseFileError,
  transitionBetween,
  waitingOf,
} from "../../lib/index";
import type { CaseFileState } from "../../lib/index";

describe("texts", () => {
  test("lays a program's words over the module's, group by group", () => {
    const texts = mergeCaseFileTexts({
      states: { open: "Aktif" },
      errors: { notFound: "Yok." },
    });
    expect(texts.states.open).toBe("Aktif");
    expect(texts.states.done).toBe(CASE_FILE_TEXTS.states.done);
    expect(texts.errors.notFound).toBe("Yok.");
    expect(mergeCaseFileTexts()).toEqual(CASE_FILE_TEXTS);
    // A group that is not an object is ignored.
    expect(
      mergeCaseFileTexts({ states: "x" } as unknown as Parameters<
        typeof mergeCaseFileTexts
      >[0]).states
    ).toEqual(CASE_FILE_TEXTS.states);
    expect(
      mergeCaseFileTexts(
        null as unknown as Parameters<typeof mergeCaseFileTexts>[0]
      )
    ).toEqual(CASE_FILE_TEXTS);
  });

  test("fills marks with own values only; an unknown mark stays", () => {
    expect(fillText("{a} ve {b}", { a: 1, b: "iki" })).toBe("1 ve iki");
    expect(fillText("{a} {x}", { a: "1" })).toBe("1 {x}");
    expect(fillText("{constructor} {toString}")).toBe(
      "{constructor} {toString}"
    );
  });
});

describe("errors", () => {
  test("every reason has a sentence and a shared code", () => {
    expect(Object.keys(CASE_FILE_REFUSAL_CODES).sort()).toEqual(
      Object.keys(CASE_FILE_TEXTS.errors).sort()
    );
    expect(new Set(Object.values(CASE_FILE_REFUSAL_CODES))).toEqual(
      new Set(["INVALID", "NOT_FOUND", "WRONG_STATUS", "BLOCKED", "FORBIDDEN"])
    );
  });

  test("a refusal carries its sentence, code, fields and reason; blockers become fields", () => {
    const error = caseFileError(
      CASE_FILE_TEXTS,
      "blocked",
      { reasons: "Eksik." },
      {
        fields: [{ field: "title", message: "Bu alan zorunlu." }],
        blockers: [{ kind: "attachment", key: "quote", message: "Ek yok." }],
      }
    );
    expect(error).toBeInstanceOf(CaseFileError);
    expect(error.name).toBe("CaseFileError");
    expect(error.code).toBe("BLOCKED");
    expect(error.message).toBe("Dosya bu aşamaya geçemez: Eksik.");
    expect(error.fields).toEqual([
      { field: "title", message: "Bu alan zorunlu." },
      { field: "quote", message: "Ek yok." },
    ]);
    expect(error.details).toEqual({
      reason: "blocked",
      blockers: [{ kind: "attachment", key: "quote", message: "Ek yok." }],
    });
    expect(caseFileError(CASE_FILE_TEXTS, "notFound").details).toEqual({
      reason: "notFound",
    });
    expect(isCaseFileError(error)).toBe(true);
    expect(isCaseFileError(new Error("x"))).toBe(false);
  });

  test("a failure that crossed a process comes back as the same error", () => {
    const revived = reviveCaseFileError({
      name: "CaseFileError",
      code: "NOT_FOUND",
      message: "Dosya bulunamadı.",
      fields: [],
      details: { reason: "notFound" },
    });
    expect(revived).toBeInstanceOf(CaseFileError);
    expect(revived.code).toBe("NOT_FOUND");
    expect(revived.details).toEqual({ reason: "notFound" });
  });
});

describe("the flow", () => {
  test("has the four states, the six transitions and the reopen permission", () => {
    expect(CASE_FILE_WORKFLOW.key).toBe("casefile.file");
    expect(CASE_FILE_WORKFLOW.states.map((state) => state.key)).toEqual([
      "open",
      "on_hold",
      "done",
      "cancelled",
    ]);
    expect(
      CASE_FILE_WORKFLOW.transitions.map((transition) => transition.key)
    ).toEqual(["hold", "resume", "complete", "convert", "cancel", "reopen"]);
    expect(CASE_FILE_PERMISSIONS.list().map((p) => p.key)).toEqual([
      CASE_FILE_REOPEN_PERMISSION,
    ]);
    const own = createCaseFileWorkflow({ states: { open: "Aktif" } });
    expect(own.states[0]?.label).toBe("Aktif");
  });

  test("a move takes the transition between its states", () => {
    const cases: [CaseFileState, CaseFileState, string | null][] = [
      ["open", "open", null],
      ["open", "on_hold", "hold"],
      ["done", "on_hold", null],
      ["open", "done", "complete"],
      ["on_hold", "done", "complete"],
      ["cancelled", "done", null],
      ["on_hold", "cancelled", "cancel"],
      ["done", "cancelled", null],
      ["on_hold", "open", "resume"],
      ["done", "open", "reopen"],
      ["cancelled", "open", "reopen"],
    ];
    for (const [from, to, transition] of cases)
      expect(transitionBetween(from, to)).toBe(transition);
  });
});

describe("waiting", () => {
  const base = {
    timeZone: "Europe/Istanbul",
    state: "open" as const,
    waitDays: 3,
    alertDays: 7,
  };

  test("counts whole days of the company's time zone", () => {
    // 23:30 in Istanbul one day, 00:30 the next: one day.
    expect(
      waitingOf({
        ...base,
        enteredAt: "2026-11-11T20:30:00.000Z",
        now: "2026-11-11T21:30:00.000Z",
      }).days
    ).toBe(1);
    expect(dayOf("2026-11-11T21:30:00.000Z", "Europe/Istanbul")).toBe(
      "2026-11-12"
    );
    expect(dayOf("2026-11-11T21:30:00.000Z", "UTC")).toBe("2026-11-11");
    // A clock behind the entry waits no days.
    expect(
      waitingOf({
        ...base,
        enteredAt: "2026-11-12T07:00:00.000Z",
        now: "2026-11-10T07:00:00.000Z",
      }).days
    ).toBe(0);
  });

  test("turns to warning past the wait days and to danger past the alert days", () => {
    const at = (days: number, extra: Partial<typeof base> = {}) =>
      waitingOf({
        ...base,
        ...extra,
        enteredAt: "2026-11-01T07:00:00.000Z",
        now: new Date(
          Date.parse("2026-11-01T07:00:00.000Z") + days * 86_400_000
        ).toISOString(),
      });
    expect(at(3).tone).toBe("neutral");
    expect(at(4).tone).toBe("warning");
    expect(at(8)).toEqual({
      days: 8,
      waitDays: 3,
      alertDays: 7,
      tone: "danger",
    });
    expect(at(30, { waitDays: null, alertDays: null } as never).tone).toBe(
      "neutral"
    );
    expect(at(30, { state: "done" } as never).tone).toBe("neutral");
  });
});
