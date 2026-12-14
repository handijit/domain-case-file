import type { FieldIssue } from "@handijitcom/data";
import type { Tone } from "@handijitcom/workflow";

import type {
  CaseFileState,
  FileTypeStage,
  StageTaskTemplate,
  TaskAssignee,
} from "../types/model";
import {
  CASE_FILE_STATES,
  DEFAULT_WAIT_DAYS,
  LIMITS,
  MAX_DAYS,
  OWN_FIELDS,
  STAGE_KEY,
  TYPE_CODE,
} from "./constants";
import { caseFileError } from "./errors";
import { fillText } from "./texts";
import type { CaseFileTexts } from "./texts";

/** The tones a stage's column may take (`@handijitcom/ui`'s tones, as workflow names them). */
const TONES: ReadonlySet<string> = new Set<Tone>([
  "neutral",
  "info",
  "progress",
  "success",
  "warning",
  "danger",
]);

/** A file type as checked: everything but the row's own columns. */
type CheckedFileType = {
  code: string;
  label: string;
  description: string;
  stages: FileTypeStage[];
  waitDays: number | null;
  alertDays: number | null;
  closeReasonRequired: boolean;
};

/** What a file type may ask for besides its own fields and stages. */
type FileTypeContext = {
  texts: CaseFileTexts;
  /** The host's fields a stage may ask for (`fields` of the service's options). */
  hostFields: ReadonlySet<string>;
  /** Whether the tasks port is wired, so a stage may make tasks. */
  tasks: boolean;
  /** Whether the attachments port is wired, so a stage may ask for attachment categories. */
  attachments: boolean;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether a value is a whole number of days the package keeps. */
const isDays = (value: unknown): value is number =>
  Number.isInteger(value) &&
  (value as number) >= 0 &&
  (value as number) <= MAX_DAYS;

const TYPE_FIELDS: ReadonlySet<string> = new Set([
  "label",
  "description",
  "stages",
  "waitDays",
  "alertDays",
  "closeReasonRequired",
]);

const STAGE_FIELDS: ReadonlySet<string> = new Set([
  "key",
  "label",
  "state",
  "tone",
  "waitDays",
  "alertDays",
  "requiredFields",
  "requiredAttachments",
  "tasks",
  "description",
]);

/** A task's assignee as given, or the default; `invalid` is told about anything else. */
const assigneeOf = (value: unknown, invalid: () => void): TaskAssignee => {
  if (value === undefined || value === "owner") return "owner";
  if (value === "none") return "none";
  if (
    isRecord(value) &&
    typeof value.userId === "string" &&
    value.userId.trim() !== "" &&
    value.userId.length <= LIMITS.userId &&
    Object.keys(value).length === 1
  )
    return { userId: value.userId };
  invalid();
  return "owner";
};

/**
 * Checks `fileTypes.define(code, input)`: the code, the label, the thresholds and the stages
 * (keys, states, tones, thresholds, required fields and attachment categories, tasks), every
 * problem at once. Throws `CaseFileError` (`INVALID`) with each problem's path in `fields`;
 * answers the type with every default filled in.
 */
const checkFileType = (
  code: unknown,
  input: unknown,
  context: FileTypeContext
): CheckedFileType => {
  const { texts } = context;
  const t = texts.invalid;
  const issues: FieldIssue[] = [];
  const issue = (field: string, message: string): void => {
    issues.push({ field, message });
  };
  const text = (
    field: string,
    value: unknown,
    max: number,
    required: boolean
  ): string => {
    if (value === undefined && !required) return "";
    if (typeof value !== "string" || (required && value.trim() === "")) {
      issue(field, t.required);
      return "";
    }
    if (value.trim().length > max) issue(field, fillText(t.tooLong, { max }));
    return value.trim();
  };
  const days = (
    field: string,
    value: unknown,
    fallback: number | null
  ): number | null => {
    if (value === undefined) return fallback;
    if (value === null) return null;
    if (!isDays(value)) {
      issue(field, fillText(t.days, { max: MAX_DAYS }));
      return null;
    }
    return value;
  };
  const ordered = (
    field: string,
    wait: number | null,
    alert: number | null
  ): void => {
    if (wait !== null && alert !== null && alert <= wait)
      issue(field, t.alertAfterWait);
  };

  if (typeof code !== "string" || !TYPE_CODE.test(code)) issue("code", t.code);
  const body = isRecord(input) ? input : {};
  if (!isRecord(input)) issue("input", t.required);
  for (const key of Object.keys(body))
    if (!TYPE_FIELDS.has(key)) issue(key, t.unknownField);
  // The label defaults to the code: `fileTypes.define(code, { stages })` is enough.
  const label =
    body.label === undefined
      ? String(code)
      : text("label", body.label, LIMITS.label, true);
  const description = text(
    "description",
    body.description,
    LIMITS.description,
    false
  );
  const waitDays = days("waitDays", body.waitDays, DEFAULT_WAIT_DAYS);
  const alertDays = days("alertDays", body.alertDays, null);
  ordered("alertDays", waitDays, alertDays);
  let closeReasonRequired = false;
  if (body.closeReasonRequired !== undefined) {
    if (typeof body.closeReasonRequired === "boolean")
      closeReasonRequired = body.closeReasonRequired;
    else issue("closeReasonRequired", t.boolean);
  }

  const fields = new Set<string>([...OWN_FIELDS, ...context.hostFields]);
  const stages: FileTypeStage[] = [];
  const seen = new Set<string>();
  const list = Array.isArray(body.stages) ? (body.stages as unknown[]) : null;
  if (list === null || list.length === 0) issue("stages", t.noOpenStage);
  for (const [index, raw] of (list ?? []).entries()) {
    const at = `stages[${String(index)}]`;
    const stage = isRecord(raw) ? raw : {};
    if (!isRecord(raw)) issue(at, t.required);
    for (const key of Object.keys(stage))
      if (!STAGE_FIELDS.has(key)) issue(`${at}.${key}`, t.unknownField);
    const key = typeof stage.key === "string" ? stage.key : "";
    if (!STAGE_KEY.test(key)) issue(`${at}.key`, t.stageKey);
    else if (seen.has(key)) issue(`${at}.key`, t.duplicateStage);
    seen.add(key);
    const state = (stage.state ?? "open") as CaseFileState;
    if (!CASE_FILE_STATES.includes(state)) issue(`${at}.state`, t.state);
    const tone = (stage.tone ?? "neutral") as Tone;
    if (!TONES.has(tone)) issue(`${at}.tone`, t.tone);
    const stageWait = days(`${at}.waitDays`, stage.waitDays, null);
    const stageAlert = days(`${at}.alertDays`, stage.alertDays, null);
    if (stageWait !== null || stageAlert !== null)
      ordered(
        `${at}.alertDays`,
        stageWait ?? waitDays,
        stageAlert ?? alertDays
      );
    const requiredFields: string[] = [];
    if (stage.requiredFields !== undefined) {
      if (!Array.isArray(stage.requiredFields))
        issue(`${at}.requiredFields`, t.required);
      else
        for (const [n, field] of (
          stage.requiredFields as unknown[]
        ).entries()) {
          if (typeof field !== "string" || !fields.has(field))
            issue(
              `${at}.requiredFields[${String(n)}]`,
              fillText(t.field, { field: String(field) })
            );
          else if (!requiredFields.includes(field)) requiredFields.push(field);
        }
    }
    const requiredAttachments: string[] = [];
    if (stage.requiredAttachments !== undefined) {
      if (!Array.isArray(stage.requiredAttachments))
        issue(`${at}.requiredAttachments`, t.required);
      else {
        if (stage.requiredAttachments.length > 0 && !context.attachments)
          issue(`${at}.requiredAttachments`, t.noAttachments);
        for (const [n, category] of (
          stage.requiredAttachments as unknown[]
        ).entries()) {
          const value = text(
            `${at}.requiredAttachments[${String(n)}]`,
            category,
            LIMITS.category,
            true
          );
          if (value !== "" && !requiredAttachments.includes(value))
            requiredAttachments.push(value);
        }
      }
    }
    const tasks: StageTaskTemplate[] = [];
    if (stage.tasks !== undefined) {
      if (!Array.isArray(stage.tasks)) issue(`${at}.tasks`, t.required);
      else {
        if (stage.tasks.length > 0 && !context.tasks)
          issue(`${at}.tasks`, t.noTasks);
        for (const [n, rawTask] of (stage.tasks as unknown[]).entries()) {
          const where = `${at}.tasks[${String(n)}]`;
          const task = isRecord(rawTask) ? rawTask : {};
          if (!isRecord(rawTask)) issue(where, t.required);
          tasks.push({
            title: text(`${where}.title`, task.title, LIMITS.taskTitle, true),
            description: text(
              `${where}.description`,
              task.description,
              LIMITS.taskDescription,
              false
            ),
            dueDays: days(`${where}.dueDays`, task.dueDays, null),
            assignee: assigneeOf(task.assignee, () => {
              issue(`${where}.assignee`, t.assignee);
            }),
          });
        }
      }
    }
    stages.push({
      key,
      label: text(`${at}.label`, stage.label, LIMITS.label, true),
      state,
      order: index,
      tone,
      waitDays: stageWait,
      alertDays: stageAlert,
      requiredFields,
      requiredAttachments,
      tasks,
      description: text(
        `${at}.description`,
        stage.description,
        LIMITS.description,
        false
      ),
    });
  }
  if (
    list !== null &&
    list.length > 0 &&
    !stages.some((each) => each.state === "open")
  )
    issue("stages", t.noOpenStage);

  if (issues.length > 0)
    throw caseFileError(texts, "invalid", {}, { fields: issues });
  return {
    code: code as string,
    label,
    description,
    stages,
    waitDays,
    alertDays,
    closeReasonRequired,
  };
};

export { checkFileType };
export type { CheckedFileType, FileTypeContext };
