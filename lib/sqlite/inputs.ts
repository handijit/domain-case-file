import { isCalendarDate, isId } from "@handijitcom/data";
import type { FieldIssue } from "@handijitcom/data";
import {
  caseFileError,
  fillText,
  LIMITS,
  RECORD_TYPE,
} from "@handijitcom/domain-case-file";
import type {
  CaseFileTexts,
  PartyRef,
  RecordRef,
} from "@handijitcom/domain-case-file";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads one call's input field by field, gathering every problem: `done()` throws them at once
 * as `CaseFileError` (`INVALID`) with each field's sentence, and refuses a field the call does
 * not know.
 */
type InputReader = {
  /** Whether the input names the field (a value of `undefined` counts as left out). */
  has: (field: string) => boolean;
  text: (field: string, max: number, required?: boolean) => string;
  optionalText: (field: string, max: number) => string | undefined;
  date: (field: string) => string | null | undefined;
  requiredDate: (field: string) => string | undefined;
  id: (field: string) => string | null | undefined;
  user: (field: string) => string | null | undefined;
  party: (field: string) => PartyRef | null | undefined;
  record: (field: string) => RecordRef | null | undefined;
  integer: (field: string, min: number, max: number) => number | undefined;
  boolean: (field: string) => boolean | undefined;
  issue: (field: string, message: string) => void;
  done: () => void;
};

const readInput = (
  input: unknown,
  texts: CaseFileTexts,
  known: readonly string[]
): InputReader => {
  const t = texts.invalid;
  const body = isRecord(input) ? input : {};
  const issues: FieldIssue[] = [];
  const issue = (field: string, message: string): void => {
    issues.push({ field, message });
  };
  if (input !== undefined && !isRecord(input)) issue("input", t.required);
  for (const key of Object.keys(body))
    if (!known.includes(key)) issue(key, t.unknownField);
  const has = (field: string): boolean =>
    Object.hasOwn(body, field) && body[field] !== undefined;
  const value = (field: string): unknown =>
    Object.hasOwn(body, field) ? body[field] : undefined;

  const optionalText = (field: string, max: number): string | undefined => {
    const given = value(field);
    if (given === undefined) return undefined;
    if (typeof given !== "string") {
      issue(field, t.required);
      return undefined;
    }
    const trimmed = given.trim();
    if (trimmed.length > max) issue(field, fillText(t.tooLong, { max }));
    return trimmed;
  };

  const record = (field: string): RecordRef | null | undefined => {
    const given = value(field);
    if (given === undefined || given === null) return given;
    if (
      !isRecord(given) ||
      typeof given.type !== "string" ||
      !RECORD_TYPE.test(given.type)
    ) {
      issue(field, t.recordType);
      return undefined;
    }
    if (!isId(given.id)) {
      issue(field, t.id);
      return undefined;
    }
    return { type: given.type, id: given.id };
  };

  const date = (field: string): string | null | undefined => {
    const given = value(field);
    if (given === undefined || given === null) return given;
    if (!isCalendarDate(given)) {
      issue(field, t.date);
      return undefined;
    }
    return given;
  };

  return {
    has,
    text: (field, max, required = false) => {
      const given = optionalText(field, max);
      if (required && (given === undefined || given === "")) {
        if (!issues.some((each) => each.field === field))
          issue(field, t.required);
        return "";
      }
      return given ?? "";
    },
    optionalText,
    date,
    requiredDate: (field) => {
      if (value(field) === null) {
        issue(field, t.date);
        return undefined;
      }
      return date(field) ?? undefined;
    },
    id: (field) => {
      const given = value(field);
      if (given === undefined || given === null) return given;
      if (!isId(given)) {
        issue(field, t.id);
        return undefined;
      }
      return given;
    },
    user: (field) => {
      const given = value(field);
      if (given === undefined || given === null) return given;
      if (
        typeof given !== "string" ||
        given.trim() === "" ||
        given.length > LIMITS.userId
      ) {
        issue(field, t.user);
        return undefined;
      }
      return given;
    },
    party: (field) => {
      const ref = record(field);
      if (ref === undefined || ref === null) return ref;
      const name = (value(field) as Record<string, unknown>).name;
      if (typeof name !== "string" || name.trim().length > LIMITS.partyName) {
        issue(`${field}.name`, fillText(t.tooLong, { max: LIMITS.partyName }));
        return undefined;
      }
      return { ...ref, name: name.trim() };
    },
    record,
    integer: (field, min, max) => {
      const given = value(field);
      if (given === undefined) return undefined;
      if (
        !Number.isInteger(given) ||
        (given as number) < min ||
        (given as number) > max
      ) {
        issue(field, t.number);
        return undefined;
      }
      return given as number;
    },
    boolean: (field) => {
      const given = value(field);
      if (given === undefined) return undefined;
      if (typeof given !== "boolean") {
        issue(field, t.boolean);
        return undefined;
      }
      return given;
    },
    issue,
    done: () => {
      if (issues.length > 0)
        throw caseFileError(texts, "invalid", {}, { fields: issues });
    },
  };
};

export { readInput };
export type { InputReader };
