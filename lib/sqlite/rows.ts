import type { JsonValue, Row } from "@handijitcom/data";
import type {
  CaseFileState,
  FileType,
  FileTypeStage,
  PartyRef,
  StageTaskTemplate,
  TaskAssignee,
} from "@handijitcom/domain-case-file";
import type {
  JsonObject,
  StageDefinition,
  Tone,
  WorkflowStage,
} from "@handijitcom/workflow";

const TONES: ReadonlySet<string> = new Set([
  "neutral",
  "info",
  "progress",
  "success",
  "warning",
  "danger",
]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textOf = (value: unknown): string =>
  typeof value === "string" ? value : "";

const textOrNull = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

const daysOf = (value: unknown): number | null =>
  Number.isInteger(value) && (value as number) >= 0 ? (value as number) : null;

const textsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((each): each is string => typeof each === "string")
    : [];

const assigneeOf = (value: unknown): TaskAssignee =>
  value === "none"
    ? "none"
    : isObject(value) && typeof value.userId === "string"
      ? { userId: value.userId }
      : "owner";

const tasksOf = (value: unknown): StageTaskTemplate[] =>
  Array.isArray(value)
    ? value.filter(isObject).flatMap((task) =>
        typeof task.title === "string" && task.title !== ""
          ? [
              {
                title: task.title,
                description: textOf(task.description),
                dueDays: daysOf(task.dueDays),
                assignee: assigneeOf(task.assignee),
              },
            ]
          : []
      )
    : [];

/**
 * A workflow stage as the file type's stage. The case file facts live in the stage's
 * `attributes`; a stage the user edited through workflow's own editor may lack any of them, so
 * each is read with its default.
 */
const toFileTypeStage = (stage: WorkflowStage): FileTypeStage => {
  const a = stage.attributes;
  return {
    key: stage.key,
    label: stage.label,
    // Workflow keeps a stage only in one of the flow's states: the four of a case file.
    state: stage.state as CaseFileState,
    order: stage.order,
    tone: TONES.has(textOf(a.tone)) ? (a.tone as Tone) : "neutral",
    waitDays: daysOf(a.waitDays),
    alertDays: daysOf(a.alertDays),
    requiredFields: textsOf(a.requiredFields),
    requiredAttachments: textsOf(a.requiredAttachments),
    tasks: tasksOf(a.tasks),
    description: textOf(a.description),
  };
};

/** A file type's stage as workflow keeps it: the case file facts in `attributes`. */
const toStageDefinition = (stage: FileTypeStage): StageDefinition => {
  const attributes: Record<string, JsonValue> = {
    tone: stage.tone,
    waitDays: stage.waitDays,
    alertDays: stage.alertDays,
    requiredFields: [...stage.requiredFields],
    requiredAttachments: [...stage.requiredAttachments],
    tasks: stage.tasks.map((task) => ({
      title: task.title,
      description: task.description,
      dueDays: task.dueDays,
      assignee:
        typeof task.assignee === "string"
          ? task.assignee
          : { ...task.assignee },
    })),
    description: stage.description,
  };
  return {
    key: stage.key,
    label: stage.label,
    state: stage.state,
    order: stage.order,
    attributes: attributes as JsonObject,
  };
};

/** A `casefile_type` row and its stage set's stages as the file type. */
const toFileType = (row: Row, stages: readonly WorkflowStage[]): FileType => ({
  id: row.id as string,
  version: row.version as number,
  code: row.code as string,
  label: row.label as string,
  description: row.description as string,
  stages: stages.map(toFileTypeStage),
  waitDays: daysOf(row.wait_days),
  alertDays: daysOf(row.alert_days),
  closeReasonRequired: row.close_reason_required === 1,
  createdAt: row.created_at as string,
  updatedAt: row.updated_at as string,
  deletedAt: textOrNull(row.deleted_at),
});

/** The party columns of a file row. */
const partyOf = (row: Row): PartyRef | null =>
  typeof row.party_type === "string" && typeof row.party_id === "string"
    ? { type: row.party_type, id: row.party_id, name: textOf(row.party_name) }
    : null;

export { partyOf, textOrNull, toFileType, toFileTypeStage, toStageDefinition };
