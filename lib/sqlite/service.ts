import { isId, newId, searchWords } from "@handijitcom/data";
import type { JsonValue, Row } from "@handijitcom/data";
import { createStore, fixedId, readCompany } from "@handijitcom/data/sqlite";
import type { DataContext, SqlValue } from "@handijitcom/data/sqlite";
import { addDays } from "@handijitcom/date";
import {
  CASE_FILE_STATES,
  CASE_FILE_TYPE,
  caseFileError,
  checkFileType,
  dayOf,
  DEFAULT_BOARD_LIMIT,
  DEFAULT_LIMIT,
  FILE_TYPE_TYPE,
  FINAL_STATES,
  fillText,
  LIMITS,
  MAX_LIMIT,
  mergeCaseFileTexts,
  OWN_FIELDS,
  REVISIT_FIELD,
  STAGE_PLAN_TYPE,
  transitionBetween,
  TYPE_CODE,
  waitingOf,
} from "@handijitcom/domain-case-file";
import type {
  Board,
  BoardCard,
  BoardColumn,
  CaseFile,
  CaseFileAttachmentPort,
  CaseFileBlocker,
  CaseFileHostValues,
  CaseFileRefusal,
  CaseFileService,
  CaseFileState,
  CaseFileTaskPort,
  CaseFileTextOverrides,
  ConvertResult,
  FileType,
  FileTypeStage,
  RecordRef,
  TimelineStage,
} from "@handijitcom/domain-case-file";
import type { TaskFields, TaskId } from "@handijitcom/domain-reminder";
import { sortKeyTr } from "@handijitcom/tr";
import { isBlank } from "@handijitcom/workflow";
import type {
  StageSetRecord,
  SubjectAdapter,
  WorkflowEngine,
} from "@handijitcom/workflow";

import { readInput } from "./inputs";
import { partyOf, textOrNull, toFileType, toStageDefinition } from "./rows";
import { CASE_FILE_TABLES } from "./tables";
import { createSubjectMover } from "./subject-move";
import type { SubjectMover } from "./subject-move";

/** Options of `createCaseFileService`. */
type CaseFileServiceOptions = {
  /**
   * The program's flow service (`createWorkflowService`), built with `CASE_FILE_WORKFLOW` among
   * its flows and this service's `subject` as the `casefile.file` adapter. A function is read on
   * every call, so the two services can be made in either order.
   */
  workflow: WorkflowEngine | (() => WorkflowEngine);
  /** The acting user (an `access` user id); default the data context's `actor`. */
  actor?: () => string | null;
  /** The company's IANA time zone; default `data_company.time_zone`, else `Europe/Istanbul`. */
  timeZone?: string | (() => string);
  /** `@handijitcom/domain-reminder`'s store (`createSqliteReminderStore`), for stage tasks. */
  tasks?: CaseFileTaskPort;
  /** `@handijitcom/domain-attachment`'s records (`createAttachmentStore`), for attachments. */
  attachments?: CaseFileAttachmentPort;
  /** The host's fields a stage may ask for (a custom field's key → its label). */
  fields?: Readonly<Record<string, string>>;
  /** The host's values of those fields for a file; required with `fields`. */
  values?: CaseFileHostValues;
  /** The program's words over `CASE_FILE_TEXTS`. */
  texts?: CaseFileTextOverrides;
};

/** The service with the owner's adapter for the flow, and a view acting for another user. */
type CaseFileEngine = CaseFileService & {
  /** The `casefile.file` adapter for `createWorkflowService`'s `subjects`. */
  subject: SubjectAdapter;
  /** The same service acting for `actorId` (the bridge's signed-in user of one call). */
  as: (actorId: string | null) => CaseFileService;
};

const DEFAULT_TIME_ZONE = "Europe/Istanbul";
const HOST_FIELD = /^[A-Za-z_][A-Za-z0-9_.]{0,63}$/;
const TASK_STATUSES: readonly string[] = ["open", "done", "cancelled", "all"];
/** The most records one `countDocuments` call names. */
const COUNT_CHUNK = MAX_LIMIT;

/** A new task's id in `@handijitcom/domain-reminder` (a UUIDv7 of its brand). */
const newTaskId = (): TaskId => newId() as TaskId;

/** What one call knows of a file type: its row and its stages from workflow. */
type TypeInfo = { row: Row; type: FileType };

/**
 * The case file service over the host's `@handijitcom/data` context (`createDataContext` in the
 * data process), after `migrateDataTables`, `migrateWorkflowSchema` and `migrateCaseFileSchema`
 * ran. Every write runs in one synchronous transaction, nested in the caller's: a file's row,
 * its ledger rows in `@handijitcom/workflow`, the tasks its stage makes and the attachments a
 * conversion copies go together or not at all.
 */
const createCaseFileService = (
  context: DataContext,
  options: CaseFileServiceOptions
): CaseFileEngine & SubjectMover => {
  if (typeof options !== "object" || options === null)
    throw new TypeError("casefile: the service needs its options");
  const flow = options.workflow as unknown;
  if (
    typeof flow !== "function" &&
    (typeof flow !== "object" ||
      flow === null ||
      typeof (flow as WorkflowEngine).moveStage !== "function")
  )
    throw new TypeError(
      "casefile: options.workflow must be the program's workflow service (createWorkflowService) or a function that answers it"
    );
  const hostFields = options.fields ?? {};
  for (const key of Object.keys(hostFields))
    if (
      !HOST_FIELD.test(key) ||
      (OWN_FIELDS as readonly string[]).includes(key)
    )
      throw new TypeError(
        `casefile: the host field "${key}" is not a field key, or is one of the file's own`
      );
  if (
    Object.keys(hostFields).length > 0 &&
    typeof options.values !== "function"
  )
    throw new TypeError(
      "casefile: options.fields needs options.values, the host's values of those fields"
    );
  const texts = mergeCaseFileTexts(options.texts);
  const types = createStore(context, CASE_FILE_TABLES.fileType);
  const files = createStore(context, CASE_FILE_TABLES.file);
  const plans = createStore(context, CASE_FILE_TABLES.stagePlan);
  const engine = (): WorkflowEngine =>
    typeof options.workflow === "function"
      ? options.workflow()
      : options.workflow;
  const zone = (): string => {
    if (typeof options.timeZone === "string") return options.timeZone;
    if (typeof options.timeZone === "function") return options.timeZone();
    return readCompany(context)?.time_zone ?? DEFAULT_TIME_ZONE;
  };
  const today = (): string => dayOf(context.now(), zone());

  /** Columns a step writes with the flow's state, by file (a conversion, a revisit day). */
  const pending = new Map<string, Record<string, SqlValue>>();

  const refuse = (
    reason: CaseFileRefusal,
    values: Readonly<Record<string, string | number>> = {},
    blockers: readonly CaseFileBlocker[] = []
  ): never => {
    throw caseFileError(texts, reason, values, { blockers });
  };

  // --- File types -------------------------------------------------------------------------

  const typeRowByCode = (code: string, deleted = false): Row | undefined =>
    types.list({
      where: "code = ?",
      params: [code],
      deleted: deleted ? "include" : "exclude",
    })[0];

  const typeRowById = (id: string): Row =>
    types.list({ where: "id = ?", params: [id], deleted: "include" })[0] as Row;

  const stageSetOf = (
    actor: string,
    code: string
  ): StageSetRecord | undefined =>
    engine()
      .listStageSets(actor, { workflow: CASE_FILE_TYPE })
      .find((set) => set.key === code);

  /** A call's memo of the types it reads, so a list reads each type's stages once. */
  const typeCache = (actor: string) => {
    const known = new Map<string, TypeInfo>();
    return (typeId: string): TypeInfo => {
      const hit = known.get(typeId);
      if (hit !== undefined) return hit;
      const row = typeRowById(typeId);
      const info = {
        row,
        type: toFileType(
          row,
          stageSetOf(actor, row.code as string)?.stages ?? []
        ),
      };
      known.set(typeId, info);
      return info;
    };
  };

  const liveType = (actor: string, code: unknown): TypeInfo => {
    const row =
      typeof code === "string" && TYPE_CODE.test(code)
        ? typeRowByCode(code)
        : undefined;
    if (row === undefined)
      return refuse("typeNotFound", { code: String(code) });
    return typeCache(actor)(row.id as string);
  };

  /**
   * The first stage of a state in the type's stage set: where the flow puts a file that enters
   * the state without a stage named (workflow's `defaultStage`, the set's order kept).
   */
  const firstStage = (
    info: TypeInfo,
    state: CaseFileState
  ): FileTypeStage | undefined =>
    info.type.stages.find((each) => each.state === state);

  // --- Files --------------------------------------------------------------------------------

  /** The thresholds that apply to a stage: its own, else its type's. */
  const thresholds = (
    type: FileType,
    stage: FileTypeStage | undefined
  ): { waitDays: number | null; alertDays: number | null } => ({
    waitDays: stage?.waitDays ?? type.waitDays,
    alertDays: stage?.alertDays ?? type.alertDays,
  });

  const toFile = (row: Row, info: TypeInfo, now: string): CaseFile => {
    const state = row.state as CaseFileState;
    const stage = textOrNull(row.stage);
    const found = info.type.stages.find((each) => each.key === stage);
    const convertedAt = textOrNull(row.converted_at);
    return {
      id: row.id as string,
      version: row.version as number,
      typeCode: info.type.code,
      title: row.title as string,
      reference: row.reference as string,
      party: partyOf(row),
      ownerUserId: textOrNull(row.owner_user_id),
      state,
      stage,
      stageEnteredAt: row.stage_entered_at as string,
      openedOn: row.opened_on as string,
      plannedDate: textOrNull(row.planned_date),
      actualDate: textOrNull(row.actual_date),
      revisitDate: textOrNull(row.revisit_date),
      closeReason: row.close_reason as string,
      conversion:
        convertedAt === null
          ? null
          : {
              target:
                typeof row.converted_type === "string" &&
                typeof row.converted_id === "string"
                  ? { type: row.converted_type, id: row.converted_id }
                  : null,
              at: convertedAt,
            },
      note: row.note as string,
      waiting: waitingOf({
        enteredAt: row.stage_entered_at as string,
        now,
        timeZone: zone(),
        state,
        ...thresholds(info.type, found),
      }),
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
      deletedAt: textOrNull(row.deleted_at),
    };
  };

  const liveRow = (id: unknown): Row => {
    const row = typeof id === "string" && isId(id) ? files.get(id) : undefined;
    return row ?? refuse("notFound");
  };

  const entityOf = (id: string): RecordRef => ({ type: CASE_FILE_TYPE, id });

  /** The file's own fields as a stage's condition reads them. */
  const ownValue = (row: Row, field: string): JsonValue => {
    const extra = pending.get(row.id as string) ?? {};
    switch (field) {
      case "reference":
        return row.reference as string;
      case "party":
        return textOrNull(row.party_id);
      case "owner":
        return textOrNull(row.owner_user_id);
      case "plannedDate":
        return textOrNull(row.planned_date);
      case "revisitDate":
        return textOrNull(extra.revisit_date ?? row.revisit_date);
      default:
        return row.note as string;
    }
  };

  /** Why a file cannot enter a stage now: its empty fields and missing attachment categories. */
  const blockersFor = (
    row: Row,
    file: CaseFile,
    stage: FileTypeStage
  ): CaseFileBlocker[] => {
    const blockers: CaseFileBlocker[] = [];
    const host =
      stage.requiredFields.some((field) => Object.hasOwn(hostFields, field)) &&
      options.values !== undefined
        ? options.values(file)
        : {};
    for (const field of stage.requiredFields) {
      const own = (OWN_FIELDS as readonly string[]).includes(field);
      const value = own
        ? ownValue(row, field)
        : Object.hasOwn(host, field)
          ? host[field]
          : undefined;
      if (isBlank(value))
        blockers.push({
          kind: "field",
          key: field,
          message: fillText(texts.blockers.field, {
            field: own
              ? texts.fields[field as keyof typeof texts.fields]
              : (hostFields[field] ?? field),
          }),
        });
    }
    if (stage.requiredAttachments.length > 0) {
      const port = options.attachments ?? refuse("attachmentsUnavailable");
      // A document written down before its file is there does not let the file in.
      const held = new Set(
        port
          .listDocuments({ entity: entityOf(file.id) })
          .filter((doc) => doc.deletedAt === null && doc.current !== null)
          .map((doc) => doc.category)
      );
      for (const category of stage.requiredAttachments)
        if (!held.has(category))
          blockers.push({
            kind: "attachment",
            key: category,
            message: fillText(texts.blockers.attachment, { category }),
          });
    }
    return blockers;
  };

  /** Refuses with `blocked` when there are blockers. */
  const refuseBlocked = (blockers: readonly CaseFileBlocker[]): void => {
    if (blockers.length > 0)
      refuse(
        "blocked",
        { reasons: blockers.map((each) => each.message).join(" ") },
        blockers
      );
  };

  // --- Stage plans: the planned day of one stage of one file --------------------------------

  const planIdOf = (fileId: string, stage: string): string =>
    fixedId(STAGE_PLAN_TYPE, `${fileId}|${stage}`);

  /** The live plan rows of a file, by stage. */
  const plansOf = (fileId: string): Map<string, Row> =>
    new Map(
      plans
        .list({ where: "file_id = ?", params: [fileId] })
        .map((plan) => [plan.stage as string, plan])
    );

  /** Sets the planned day of one stage of one file; null removes the plan. */
  const writePlan = (
    fileId: string,
    stage: string,
    plannedDate: string | null
  ): void => {
    const planId = planIdOf(fileId, stage);
    const existing = plans.list({
      where: "id = ?",
      params: [planId],
      deleted: "include",
    })[0];
    const live = existing?.deleted_at === null ? existing : undefined;
    if (plannedDate === null) {
      if (live !== undefined) plans.remove(planId, live.version as number);
      return;
    }
    if (existing === undefined)
      plans.insert({
        id: planId,
        file_id: fileId,
        stage,
        planned_date: plannedDate,
      });
    else {
      const row = live ?? plans.restore(planId, existing.version as number);
      plans.update(planId, row.version as number, {
        planned_date: plannedDate,
      });
    }
  };

  /** The tasks a stage makes as the file enters it, but those still open under the same title. */
  const makeTasks = (
    actor: string,
    file: CaseFile,
    stage: FileTypeStage | undefined
  ): void => {
    if (stage === undefined || stage.tasks.length === 0) return;
    const port = options.tasks ?? refuse("tasksUnavailable");
    const target = entityOf(file.id);
    const open = new Set(
      port
        .tasks({ target, status: "open", limit: MAX_LIMIT })
        .items.map((task) => task.title)
    );
    const day = today();
    const inserts = stage.tasks
      .filter((task) => !open.has(task.title))
      .map((task) => ({
        op: "insert" as const,
        id: newTaskId(),
        values: {
          title: task.title,
          description: task.description,
          kind: null,
          target,
          assigneeUserId:
            task.assignee === "owner"
              ? file.ownerUserId
              : task.assignee === "none"
                ? null
                : task.assignee.userId,
          dueDate: task.dueDays === null ? null : addDays(day, task.dueDays),
          status: "open",
          resultNote: "",
          closedAt: null,
          createdBy: actor,
        } satisfies TaskFields,
      }));
    if (inserts.length > 0) port.apply({ tasks: inserts });
  };

  /** The acting user, or `noActor`: the flow names who moved each file. */
  const actorFrom = (who: () => string | null) => (): string => {
    const actor = who();
    return typeof actor === "string" && actor.trim() !== ""
      ? actor
      : refuse("noActor");
  };

  /** Runs a step in which the flow writes `patch` along with the file's new state. */
  const withPending = <T>(
    id: string,
    patch: Record<string, SqlValue>,
    work: () => T
  ): T => {
    pending.set(id, patch);
    try {
      return work();
    } finally {
      pending.delete(id);
    }
  };

  // --- The owner's adapter ----------------------------------------------------------------

  const subject: SubjectAdapter = {
    read: (id) => {
      const row = files.get(id);
      if (row === undefined) return null;
      const extra = pending.get(id) ?? {};
      return {
        id,
        state: row.state as string,
        stage: textOrNull(row.stage),
        version: row.version as number,
        values: {
          [REVISIT_FIELD]: textOrNull(extra.revisit_date ?? row.revisit_date),
        },
        stageSet: typeRowById(row.type_id as string).code as string,
      };
    },
    write: ({ id, version, state, stage, record }) => {
      const row = files.require(id);
      const patch: Record<string, SqlValue> = {
        ...(pending.get(id) ?? {}),
        state,
        stage,
        // The flow writes only a change of state or stage: the file enters its stage now.
        stage_entered_at: record.occurredAt,
      };
      const was = FINAL_STATES.has(row.state as CaseFileState);
      const is = FINAL_STATES.has(state as CaseFileState);
      if (is && !was) {
        patch.actual_date = dayOf(record.occurredAt, zone());
        patch.close_reason = record.reason;
      }
      if (was && !is) {
        patch.actual_date = null;
        patch.close_reason = "";
        patch.converted_type = null;
        patch.converted_id = null;
        patch.converted_at = null;
      }
      files.update(id, version, patch);
    },
  };

  // --- The service for one actor --------------------------------------------------------

  const serviceFor = (who: () => string | null): CaseFileService => {
    const actorOf = actorFrom(who);

    /** A stage of the file's type by key, or `unknownStage`. */
    const stageOf = (info: TypeInfo, key: unknown): FileTypeStage =>
      info.type.stages.find((each) => each.key === key) ??
      refuse("unknownStage", { stage: String(key) });

    const define: CaseFileService["fileTypes"]["define"] = (code, input) => {
      const actor = actorOf();
      const checked = checkFileType(code, input, {
        texts,
        hostFields: new Set(Object.keys(hostFields)),
        tasks: options.tasks !== undefined,
        attachments: options.attachments !== undefined,
      });
      return context.transaction(() => {
        const values = {
          code: checked.code,
          label: checked.label,
          label_sort: sortKeyTr(checked.label),
          description: checked.description,
          wait_days: checked.waitDays,
          alert_days: checked.alertDays,
          close_reason_required: checked.closeReasonRequired,
        };
        const id = fixedId(FILE_TYPE_TYPE, checked.code);
        const existing = types.list({
          where: "id = ?",
          params: [id],
          deleted: "include",
        })[0];
        let row: Row;
        if (existing === undefined) row = types.insert({ id, ...values });
        else {
          const live =
            existing.deleted_at === null
              ? existing
              : types.restore(id, existing.version as number);
          row = types.update(id, live.version as number, values);
        }
        const set = stageSetOf(actor, checked.code);
        const saved = engine().saveStageSet(actor, {
          workflow: CASE_FILE_TYPE,
          ...(set?.id === null || set === undefined
            ? {}
            : { id: set.id, version: set.version as number }),
          key: checked.code,
          label: checked.label,
          stages: checked.stages.map(toStageDefinition),
        });
        return toFileType(row, saved.stages);
      });
    };

    const getType: CaseFileService["fileTypes"]["get"] = (code) => {
      const actor = actorOf();
      const row =
        typeof code === "string" && TYPE_CODE.test(code)
          ? typeRowByCode(code)
          : undefined;
      return row === undefined
        ? null
        : toFileType(row, stageSetOf(actor, code)?.stages ?? []);
    };

    const listTypes: CaseFileService["fileTypes"]["list"] = () => {
      const actor = actorOf();
      const sets = new Map(
        engine()
          .listStageSets(actor, { workflow: CASE_FILE_TYPE })
          .map((set) => [set.key, set.stages])
      );
      return types
        .list({ orderBy: "label_sort, code" })
        .map((row) => toFileType(row, sets.get(row.code as string) ?? []));
    };

    const removeType: CaseFileService["fileTypes"]["remove"] = (code) => {
      const actor = actorOf();
      context.transaction(() => {
        const { row } = liveType(actor, code);
        const count = files.count({
          where: "type_id = ?",
          params: [row.id as SqlValue],
          deleted: "include",
        });
        if (count > 0) refuse("typeInUse", { count });
        const set = stageSetOf(actor, row.code as string);
        // A set the user took out of workflow already leaves nothing to remove.
        if (set !== undefined)
          engine().removeStageSet(actor, {
            id: set.id as string,
            version: set.version as number,
          });
        types.remove(row.id as string, row.version as number);
      });
    };

    const FILE_FIELDS = [
      "id",
      "version",
      "type",
      "title",
      "reference",
      "party",
      "ownerUserId",
      "openedOn",
      "plannedDate",
      "actualDate",
      "revisitDate",
      "note",
      "stage",
    ];

    /** The columns a save writes, from the fields the input names. */
    const columnsOf = (
      reader: ReturnType<typeof readInput>
    ): Record<string, SqlValue> => {
      const patch: Record<string, SqlValue> = {};
      const set = (column: string, value: SqlValue | undefined): void => {
        if (value !== undefined) patch[column] = value;
      };
      if (reader.has("title"))
        set("title", reader.text("title", LIMITS.title, true));
      set("reference", reader.optionalText("reference", LIMITS.reference));
      if (reader.has("party")) {
        const party = reader.party("party");
        if (party !== undefined) {
          patch.party_type = party?.type ?? null;
          patch.party_id = party?.id ?? null;
          patch.party_name = party?.name ?? "";
        }
      }
      set("owner_user_id", reader.user("ownerUserId"));
      set("opened_on", reader.requiredDate("openedOn"));
      set("planned_date", reader.date("plannedDate"));
      set("actual_date", reader.date("actualDate"));
      set("revisit_date", reader.date("revisitDate"));
      set("note", reader.optionalText("note", LIMITS.note));
      return patch;
    };

    const save: CaseFileService["files"]["save"] = (input) => {
      const actor = actorOf();
      return context.transaction(() => {
        const reader = readInput(input, texts, FILE_FIELDS);
        const id = reader.id("id");
        const now = context.now();
        if (id === undefined || id === null) {
          if (reader.has("version"))
            reader.issue("version", texts.invalid.unknownField);
          const code = reader.text("type", 64, true);
          if (!reader.has("title"))
            reader.issue("title", texts.invalid.required);
          const patch = columnsOf(reader);
          const asked = reader.optionalText("stage", 64);
          reader.done();
          const info = liveType(actor, code);
          let stage: string | null = null;
          if (asked !== undefined) {
            const found = info.type.stages.find((each) => each.key === asked);
            if (found === undefined || found.state !== "open")
              return refuse("unknownStage", { stage: asked });
            stage = asked;
          } else stage = firstStage(info, "open")?.key ?? null;
          const row = files.insert({
            type_id: info.row.id,
            reference: "",
            party_name: "",
            close_reason: "",
            note: "",
            opened_on: today(),
            ...patch,
            state: "open",
            stage,
            stage_entered_at: now,
          });
          engine().start(actor, {
            subjectType: CASE_FILE_TYPE,
            subjectId: row.id as string,
            state: "open",
            ...(stage === null ? {} : { stage }),
          });
          const file = toFile(files.require(row.id as string), info, now);
          makeTasks(
            actor,
            file,
            info.type.stages.find((each) => each.key === stage)
          );
          return file;
        }
        const version = reader.integer("version", 1, Number.MAX_SAFE_INTEGER);
        if (version === undefined)
          reader.issue("version", texts.invalid.required);
        if (reader.has("stage"))
          reader.issue("stage", texts.invalid.unknownField);
        const row = liveRow(id);
        const info = typeCache(actor)(row.type_id as string);
        if (reader.has("type") && input.type !== info.type.code)
          reader.issue("type", texts.invalid.typeChange);
        const patch = columnsOf(reader);
        reader.done();
        const updated = files.update(id, version as number, patch);
        return toFile(updated, info, now);
      });
    };

    const get: CaseFileService["files"]["get"] = (id) => {
      const actor = actorOf();
      const row =
        typeof id === "string" && isId(id) ? files.get(id) : undefined;
      return row === undefined
        ? null
        : toFile(row, typeCache(actor)(row.type_id as string), context.now());
    };

    /**
     * A query's conditions over the folded search words: each a part of the `search` column
     * (`searchWords` folds the input as the column is folded, letters and digits only, so no
     * word holds a `LIKE` wildcard).
     */
    const searchWhere = (
      search: string | undefined,
      where: string[],
      params: SqlValue[]
    ): void => {
      for (const word of searchWords(search ?? "")) {
        where.push("search LIKE ?");
        params.push(`%${word}%`);
      }
    };

    const list: CaseFileService["files"]["list"] = (query = {}) => {
      const actor = actorOf();
      const reader = readInput(query, texts, [
        "type",
        "state",
        "stage",
        "ownerUserId",
        "party",
        "search",
        "deleted",
        "limit",
        "offset",
      ]);
      const where: string[] = [];
      const params: SqlValue[] = [];
      const code = reader.optionalText("type", 64);
      const state = reader.optionalText("state", 16);
      if (
        state !== undefined &&
        !(CASE_FILE_STATES as readonly string[]).includes(state)
      )
        reader.issue("state", texts.invalid.state);
      const stage = reader.optionalText("stage", 64);
      const owner = reader.user("ownerUserId");
      const party = reader.record("party");
      const search = reader.optionalText("search", LIMITS.title);
      const deleted = reader.optionalText("deleted", 16);
      if (deleted !== undefined && deleted !== "exclude" && deleted !== "only")
        reader.issue("deleted", texts.invalid.unknownField);
      const limit = reader.integer("limit", 1, MAX_LIMIT) ?? DEFAULT_LIMIT;
      const offset = reader.integer("offset", 0, Number.MAX_SAFE_INTEGER) ?? 0;
      reader.done();
      if (code !== undefined) {
        const row =
          typeRowByCode(code, true) ?? refuse("typeNotFound", { code });
        where.push("type_id = ?");
        params.push(row.id as string);
      }
      if (state !== undefined) {
        where.push("state = ?");
        params.push(state);
      }
      if (stage !== undefined) {
        where.push("stage = ?");
        params.push(stage);
      }
      if (owner === null) where.push("owner_user_id IS NULL");
      else if (owner !== undefined) {
        where.push("owner_user_id = ?");
        params.push(owner);
      }
      if (party !== undefined && party !== null) {
        where.push("party_type = ? AND party_id = ?");
        params.push(party.type, party.id);
      }
      searchWhere(search, where, params);
      const filter = {
        ...(where.length > 0 ? { where: where.join(" AND "), params } : {}),
        deleted: deleted === "only" ? ("only" as const) : ("exclude" as const),
      };
      const typeOf = typeCache(actor);
      const now = context.now();
      return {
        items: files
          .list({
            ...filter,
            orderBy: "created_at DESC, id DESC",
            limit,
            offset,
          })
          .map((row) => toFile(row, typeOf(row.type_id as string), now)),
        total: files.count(filter),
      };
    };

    const move: CaseFileService["files"]["move"] = (
      id,
      stage,
      moveOptions = {}
    ) => {
      const actor = actorOf();
      return context.transaction(() => {
        const reader = readInput(moveOptions, texts, [
          "reason",
          "version",
          "revisitDate",
        ]);
        const reason = reader.text("reason", LIMITS.reason);
        const version = reader.integer("version", 1, Number.MAX_SAFE_INTEGER);
        const revisit = reader.date("revisitDate");
        reader.done();
        const row = liveRow(id);
        const info = typeCache(actor)(row.type_id as string);
        const target = stageOf(info, stage);
        const from = row.state as CaseFileState;
        if (
          target.state === "cancelled" &&
          from !== "cancelled" &&
          info.type.closeReasonRequired &&
          reason === ""
        )
          refuse("reasonRequired");
        const patch: Record<string, SqlValue> =
          revisit === undefined || revisit === null
            ? {}
            : { revisit_date: revisit };
        const now = context.now();
        const before = toFile(row, info, now);
        withPending(row.id as string, patch, () => {
          refuseBlocked(blockersFor(row, before, target));
          const transition = transitionBetween(from, target.state);
          engine().moveStage(actor, {
            subjectType: CASE_FILE_TYPE,
            subjectId: row.id as string,
            stage: target.key,
            ...(version === undefined ? {} : { version }),
            ...(reason === "" ? {} : { reason }),
            ...(transition === null ? {} : { transition }),
          });
        });
        const file = toFile(files.require(row.id as string), info, now);
        makeTasks(actor, file, target);
        return file;
      });
    };

    const board: CaseFileService["files"]["board"] = (code, query = {}) => {
      const actor = actorOf();
      const reader = readInput(query, texts, [
        "ownerUserId",
        "search",
        "limit",
        "includeClosed",
      ]);
      const owner = reader.user("ownerUserId");
      const search = reader.optionalText("search", LIMITS.title);
      const limit =
        reader.integer("limit", 1, MAX_LIMIT) ?? DEFAULT_BOARD_LIMIT;
      const includeClosed = reader.boolean("includeClosed") ?? true;
      reader.done();
      const info = liveType(actor, code);
      const where = ["type_id = ?"];
      const params: SqlValue[] = [info.row.id as string];
      if (owner === null) where.push("owner_user_id IS NULL");
      else if (owner !== undefined) {
        where.push("owner_user_id = ?");
        params.push(owner);
      }
      searchWhere(search, where, params);
      const now = context.now();
      const day = dayOf(now, zone());
      const columns: BoardColumn[] = info.type.stages.map((stage) => {
        const final = FINAL_STATES.has(stage.state);
        const filter = {
          where: [...where, "state = ?", "stage = ?"].join(" AND "),
          params: [...params, stage.state, stage.key],
        };
        const count = files.count(filter);
        const rows =
          final && !includeClosed
            ? []
            : files.list({
                ...filter,
                orderBy: final
                  ? "stage_entered_at DESC, id DESC"
                  : "stage_entered_at ASC, id ASC",
                limit,
              });
        return {
          stage: stage.key,
          label: stage.label,
          state: stage.state,
          tone: stage.tone,
          final,
          count,
          cards: rows.map((row): BoardCard => {
            const file = toFile(row, info, now);
            return {
              id: file.id,
              version: file.version,
              title: file.title,
              reference: file.reference,
              party: file.party,
              ownerUserId: file.ownerUserId,
              plannedDate: file.plannedDate,
              late:
                !final && file.plannedDate !== null && file.plannedDate < day,
              stageEnteredAt: file.stageEnteredAt,
              waiting: file.waiting,
              attachments: null,
            };
          }),
        };
      });
      if (options.attachments !== undefined) {
        const ids = columns.flatMap((column) =>
          column.cards.map((card) => card.id)
        );
        // The port counts at most `COUNT_CHUNK` records per call (domain-attachment's limit is
        // 1,000); a board of several full columns asks in parts.
        const counts: Record<string, number> = {};
        for (let start = 0; start < ids.length; start += COUNT_CHUNK)
          Object.assign(
            counts,
            options.attachments.countDocuments({
              entityType: CASE_FILE_TYPE,
              ids: ids.slice(start, start + COUNT_CHUNK),
            })
          );
        for (const column of columns)
          for (const card of column.cards)
            card.attachments = counts[card.id] ?? 0;
      }
      const staged = columns.reduce((sum, column) => sum + column.count, 0);
      const result: Board = {
        type: { code: info.type.code, label: info.type.label },
        columns,
        unstaged: files.count({ where: where.join(" AND "), params }) - staged,
      };
      return result;
    };

    /** The `done` stage a conversion of the file enters: the one asked, else the first. */
    const convertStageOf = (
      info: TypeInfo,
      asked: string | undefined
    ): FileTypeStage | null => {
      if (asked === undefined) return firstStage(info, "done") ?? null;
      const found = stageOf(info, asked);
      return found.state === "done"
        ? found
        : refuse("unknownStage", { stage: asked });
    };

    const convert: CaseFileService["files"]["convert"] = (
      id,
      convertOptions = {}
    ) => {
      const actor = actorOf();
      return context.transaction(() => {
        const reader = readInput(convertOptions, texts, [
          "target",
          "reason",
          "version",
          "stage",
          "copyAttachments",
        ]);
        const target = reader.record("target") ?? null;
        const reason = reader.text("reason", LIMITS.reason);
        const version = reader.integer("version", 1, Number.MAX_SAFE_INTEGER);
        const asked = reader.optionalText("stage", 64);
        const copy = reader.boolean("copyAttachments") ?? false;
        reader.done();
        const row = liveRow(id);
        if (row.converted_at !== null) refuse("alreadyConverted");
        const info = typeCache(actor)(row.type_id as string);
        const now = context.now();
        const before = toFile(row, info, now);
        const stage = convertStageOf(info, asked);
        if (before.state !== "open" && before.state !== "on_hold") {
          const blocker: CaseFileBlocker = {
            kind: "state",
            key: before.state,
            message: fillText(texts.blockers.state, {
              state: texts.states[before.state],
            }),
          };
          refuse("notConvertible", { reasons: blocker.message }, [blocker]);
        }
        if (stage !== null) refuseBlocked(blockersFor(row, before, stage));
        if (copy && options.attachments === undefined)
          refuse("attachmentsUnavailable");
        withPending(
          row.id as string,
          {
            converted_type: target?.type ?? null,
            converted_id: target?.id ?? null,
            converted_at: now,
          },
          () => {
            engine().transition(actor, {
              subjectType: CASE_FILE_TYPE,
              subjectId: row.id as string,
              transition: "convert",
              ...(stage === null ? {} : { stage: stage.key }),
              ...(version === undefined ? {} : { version }),
              ...(reason === "" ? {} : { reason }),
            });
          }
        );
        const attachmentsCopied =
          copy && target !== null && options.attachments !== undefined
            ? options.attachments.copyDocuments({
                from: entityOf(row.id as string),
                to: target,
              }).length
            : 0;
        const file = toFile(files.require(row.id as string), info, now);
        makeTasks(actor, file, stage ?? undefined);
        const result: ConvertResult = { file, target, attachmentsCopied };
        return result;
      });
    };

    const reopen: CaseFileService["files"]["reopen"] = (id, reopenOptions) => {
      const actor = actorOf();
      return context.transaction(() => {
        const reader = readInput(reopenOptions, texts, [
          "reason",
          "stage",
          "version",
        ]);
        const reason = reader.text("reason", LIMITS.reason, true);
        const asked = reader.optionalText("stage", 64);
        const version = reader.integer("version", 1, Number.MAX_SAFE_INTEGER);
        reader.done();
        const row = liveRow(id);
        const info = typeCache(actor)(row.type_id as string);
        let stage: FileTypeStage | undefined;
        if (asked !== undefined) {
          stage = stageOf(info, asked);
          if (stage.state !== "open") refuse("unknownStage", { stage: asked });
        } else stage = firstStage(info, "open");
        const now = context.now();
        const before = toFile(row, info, now);
        if (stage !== undefined) refuseBlocked(blockersFor(row, before, stage));
        engine().transition(actor, {
          subjectType: CASE_FILE_TYPE,
          subjectId: row.id as string,
          transition: "reopen",
          reason,
          ...(stage === undefined ? {} : { stage: stage.key }),
          ...(version === undefined ? {} : { version }),
        });
        const file = toFile(files.require(row.id as string), info, now);
        makeTasks(actor, file, stage);
        return file;
      });
    };

    const removeFile: CaseFileService["files"]["remove"] = (id, version) => {
      const actor = actorOf();
      const row = liveRow(id);
      const removed = files.remove(row.id as string, version);
      return toFile(
        removed,
        typeCache(actor)(row.type_id as string),
        context.now()
      );
    };

    const restoreFile: CaseFileService["files"]["restore"] = (id, version) => {
      const actor = actorOf();
      const row =
        typeof id === "string" && isId(id)
          ? files.list({ where: "id = ?", params: [id], deleted: "only" })[0]
          : undefined;
      if (row === undefined) refuse("notFound");
      const restored = files.restore(id, version);
      return toFile(
        restored,
        typeCache(actor)(restored.type_id as string),
        context.now()
      );
    };

    const planStage: CaseFileService["files"]["planStage"] = (
      id,
      stage,
      plannedDate
    ) => {
      const actor = actorOf();
      context.transaction(() => {
        const reader = readInput({ plannedDate }, texts, ["plannedDate"]);
        const day = reader.date("plannedDate");
        if (plannedDate === undefined)
          reader.issue("plannedDate", texts.invalid.date);
        reader.done();
        const row = liveRow(id);
        const info = typeCache(actor)(row.type_id as string);
        const found = stageOf(info, stage);
        writePlan(row.id as string, found.key, day ?? null);
      });
    };

    const history: CaseFileService["files"]["history"] = (id) => {
      const actor = actorOf();
      const row = liveRow(id);
      return engine().history(actor, {
        subjectType: CASE_FILE_TYPE,
        subjectId: row.id as string,
      });
    };

    const timeline: CaseFileService["files"]["timeline"] = (id) => {
      const actor = actorOf();
      const row = liveRow(id);
      const info = typeCache(actor)(row.type_id as string);
      const records = engine().history(actor, {
        subjectType: CASE_FILE_TYPE,
        subjectId: row.id as string,
      });
      const planned = plansOf(row.id as string);
      const day = today();
      return info.type.stages.map((stage): TimelineStage => {
        let enteredAt: string | null = null;
        let leftAt: string | null = null;
        for (const [index, record] of records.entries()) {
          const before = records[index - 1];
          const entered =
            record.toStage === stage.key && before?.toStage !== stage.key;
          if (entered) {
            enteredAt = record.occurredAt;
            leftAt = null;
          } else if (
            enteredAt !== null &&
            leftAt === null &&
            record.toStage !== stage.key
          )
            leftAt = record.occurredAt;
        }
        const plannedDate = textOrNull(planned.get(stage.key)?.planned_date);
        return {
          stage: stage.key,
          label: stage.label,
          state: stage.state,
          plannedDate,
          enteredAt,
          leftAt,
          current: row.stage === stage.key,
          late:
            plannedDate !== null &&
            (enteredAt === null
              ? day > plannedDate
              : dayOf(enteredAt, zone()) > plannedDate),
        };
      });
    };

    const tasks: CaseFileService["files"]["tasks"] = (id, status = "open") => {
      actorOf();
      const row = liveRow(id);
      const port = options.tasks ?? refuse("tasksUnavailable");
      if (!TASK_STATUSES.includes(status))
        throw caseFileError(
          texts,
          "invalid",
          {},
          { fields: [{ field: "status", message: texts.invalid.status }] }
        );
      return port.tasks({
        target: entityOf(row.id as string),
        status,
        limit: MAX_LIMIT,
      }).items;
    };

    const addTask: CaseFileService["files"]["addTask"] = (id, input) => {
      const actor = actorOf();
      return context.transaction(() => {
        const reader = readInput(input, texts, [
          "title",
          "description",
          "dueDate",
          "assigneeUserId",
        ]);
        const title = reader.text("title", LIMITS.taskTitle, true);
        const description = reader.text("description", LIMITS.taskDescription);
        const dueDate = reader.date("dueDate") ?? null;
        const assignee = reader.user("assigneeUserId");
        reader.done();
        const row = liveRow(id);
        const port = options.tasks ?? refuse("tasksUnavailable");
        const taskId = newTaskId();
        port.apply({
          tasks: [
            {
              op: "insert",
              id: taskId,
              values: {
                title,
                description,
                kind: null,
                target: entityOf(row.id as string),
                assigneeUserId:
                  assignee === undefined
                    ? textOrNull(row.owner_user_id)
                    : assignee,
                dueDate,
                status: "open",
                resultNote: "",
                closedAt: null,
                createdBy: actor,
              },
            },
          ],
        });
        return port.getTask(taskId) as NonNullable<
          ReturnType<CaseFileTaskPort["getTask"]>
        >;
      });
    };

    const attachments: CaseFileService["files"]["attachments"] = (id) => {
      actorOf();
      const row = liveRow(id);
      const port = options.attachments ?? refuse("attachmentsUnavailable");
      return port.listDocuments({ entity: entityOf(row.id as string) });
    };

    return {
      fileTypes: { define, get: getType, list: listTypes, remove: removeType },
      files: {
        save,
        get,
        list,
        move,
        board,
        convert,
        reopen,
        remove: removeFile,
        restore: restoreFile,
        planStage,
        timeline,
        history,
        tasks,
        addTask,
        attachments,
      },
    };
  };

  const own = serviceFor(options.actor ?? context.actor);
  return {
    ...createSubjectMover(context),
    ...own,
    subject,
    as: (actorId) => serviceFor(() => actorId),
  };
};

export { createCaseFileService };
export type { CaseFileEngine, CaseFileServiceOptions };
