import type { JsonValue } from "@handijitcom/data";
import type { AttachmentRecords } from "@handijitcom/domain-attachment";
import type { SyncReminderStore, Task } from "@handijitcom/domain-reminder";
import type { Tone, TransitionRecord } from "@handijitcom/workflow";

/**
 * A case file's core state, one of the four states of the package's flow (`casefile.file`):
 * open, on hold (with a day to take it up again), done (completed, or closed with a link to the
 * record it became: an opportunity won) and cancelled (lost). A file type's stages are the steps
 * inside these states.
 */
type CaseFileState = "open" | "on_hold" | "done" | "cancelled";

/** A record of another package (ORTAK §2): `<short name>.<entity>` and its id. */
type RecordRef = { type: string; id: string };

/** The file's main party (`party.account`, a contact): its record and the name shown. */
type PartyRef = RecordRef & {
  /** A display copy of the party's name; never a key. */
  name: string;
};

/** Who a stage task goes to: the file's owner, nobody, or one `access` user. */
type TaskAssignee = "owner" | "none" | { userId: string };

/** A task a stage makes when a file enters it. */
type StageTaskTemplate = {
  title: string;
  description: string;
  /** Days after the entry day (in the company's time zone) the task is due; null: no due day. */
  dueDays: number | null;
  assignee: TaskAssignee;
};

/** A stage task as a file type is defined with it; left-out fields take their defaults. */
type StageTaskTemplateInput = {
  title: string;
  description?: string;
  /** Default null (no due day). */
  dueDays?: number | null;
  /** Default `owner`. */
  assignee?: TaskAssignee;
};

/** A stage as a file type is defined with it. */
type StageInput = {
  /** `[a-z][a-z0-9_]*`, at most 64 characters, unique in the type. */
  key: string;
  label: string;
  /** The core state it belongs to; default `open`. */
  state?: CaseFileState;
  /** The column's colour on the board, a tone of `@handijitcom/ui`; default `neutral`. */
  tone?: Tone;
  /** Days a file may wait in the stage before its card turns to `warning`; default the type's. */
  waitDays?: number | null;
  /** Days after which the card turns to `danger`; default the type's. */
  alertDays?: number | null;
  /** The file's fields (or the host's) that must be filled before it enters the stage. */
  requiredFields?: readonly string[];
  /** The attachment categories the file must hold, with their files, before it enters the stage. */
  requiredAttachments?: readonly string[];
  /** The tasks made when a file enters the stage. */
  tasks?: readonly StageTaskTemplateInput[];
  /** One sentence for the settings screen. */
  description?: string;
};

/** A stage of a file type, as the service answers it. */
type FileTypeStage = {
  key: string;
  label: string;
  state: CaseFileState;
  /** Its place on the board (the order the type was defined with). */
  order: number;
  tone: Tone;
  /** The stage's own threshold, or null when it takes the type's. */
  waitDays: number | null;
  alertDays: number | null;
  requiredFields: readonly string[];
  requiredAttachments: readonly string[];
  tasks: readonly StageTaskTemplate[];
  description: string;
};

/** What `fileTypes.define(code, input)` takes: the type's stages and its rules. */
type FileTypeInput = {
  /** The name shown on screen; default the code. */
  label?: string;
  description?: string;
  /** The stages in board order; at least one in the `open` state (a new file's first stage). */
  stages: readonly StageInput[];
  /** Days a file may wait in a stage before its card turns to `warning`; default 3, null: never. */
  waitDays?: number | null;
  /** Days after which the card turns to `danger`; default null (never). */
  alertDays?: number | null;
  /** Whether cancelling (losing) a file asks for a reason; default false. */
  closeReasonRequired?: boolean;
};

/** A file type: its row and its stages, which `@handijitcom/workflow` keeps as a stage set. */
type FileType = {
  id: string;
  version: number;
  /** The type's code, also its stage set's key in `@handijitcom/workflow`; never changes. */
  code: string;
  label: string;
  description: string;
  stages: readonly FileTypeStage[];
  waitDays: number | null;
  alertDays: number | null;
  closeReasonRequired: boolean;
  createdAt: string;
  updatedAt: string;
  /** When it was removed; null while it is in use. */
  deletedAt: string | null;
};

/** How long a file has been in its stage, and the colour its card takes. */
type Waiting = {
  /** Whole calendar days in the company's time zone since the file entered its stage. */
  days: number;
  /** The warning threshold that applies, or null. */
  waitDays: number | null;
  /** The danger threshold that applies, or null. */
  alertDays: number | null;
  /** `warning` past `waitDays`, `danger` past `alertDays`; `neutral` otherwise and once closed. */
  tone: "neutral" | "warning" | "danger";
};

/** Where a file was closed with a link to a record (`files.convert`). */
type Conversion = {
  /** The record it became (a work order, a sale), when the engine named one. */
  target: RecordRef | null;
  at: string;
};

/** A case file. */
type CaseFile = {
  id: string;
  /** The optimistic lock (ORTAK §3): pass it back to change the file. */
  version: number;
  typeCode: string;
  title: string;
  /** The user's own number for it, or "". */
  reference: string;
  party: PartyRef | null;
  /** The responsible user (an `access` user id), or null. */
  ownerUserId: string | null;
  state: CaseFileState;
  stage: string | null;
  /** When it entered its stage (or its state, without a stage). */
  stageEnteredAt: string;
  /** The day it was opened, `YYYY-MM-DD`. */
  openedOn: string;
  /** The day it is planned to be finished, or null. */
  plannedDate: string | null;
  /** The day it was finished (done or cancelled), or null while it is open. */
  actualDate: string | null;
  /** The day an on-hold file is taken up again, or null. */
  revisitDate: string | null;
  /** Why it was closed (the reason given when it was finished or cancelled), or "". */
  closeReason: string;
  conversion: Conversion | null;
  note: string;
  waiting: Waiting;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

/** A new file (`id` left out) or a change to one (`id` and `version`); left-out fields stay. */
type FileInput = {
  id?: string;
  version?: number;
  /** The file type's code; a new file only (a type never changes). */
  type?: string;
  title?: string;
  reference?: string;
  party?: PartyRef | null;
  ownerUserId?: string | null;
  /** Default today in the company's time zone. */
  openedOn?: string;
  plannedDate?: string | null;
  actualDate?: string | null;
  revisitDate?: string | null;
  note?: string;
  /** A new file only: the `open` stage it starts in; default the type's first one. */
  stage?: string;
};

/** A list request. */
type FileQuery = {
  type?: string;
  state?: CaseFileState;
  stage?: string;
  /** Only this user's files; null: only the files nobody owns. */
  ownerUserId?: string | null;
  party?: RecordRef;
  /** Words to find in the title, the reference, the party's name and the note. */
  search?: string;
  /** `only`: the bin. Default the files in use. */
  deleted?: "exclude" | "only";
  /** 1–500, default 100. */
  limit?: number;
  offset?: number;
};

/** One page of files, the newest first. */
type FilePage = { items: CaseFile[]; total: number };

/** A stage move (a board's drag). */
type MoveOptions = {
  /** Why: required when the type asks it of a cancellation, or when the flow asks it (reopening). */
  reason?: string;
  /** The version the user saw; a newer file refuses with `VERSION_CONFLICT`. */
  version?: number;
  /** The day an on-hold file is taken up again; an `on_hold` stage needs one. */
  revisitDate?: string;
};

/** What `files.convert` takes. */
type ConvertOptions = {
  /** The record the engine made from the file (the work order of a won opportunity). */
  target?: RecordRef | null;
  reason?: string;
  version?: number;
  /** The `done` stage to enter; default the type's first `done` stage. */
  stage?: string;
  /** Copies the file's attachments to `target` (`domain-attachment`'s `copyDocuments`); default false. */
  copyAttachments?: boolean;
};

/** What a conversion did. */
type ConvertResult = {
  file: CaseFile;
  target: RecordRef | null;
  /** How many attachments were copied to the target. */
  attachmentsCopied: number;
};

/** Why a step cannot be taken: a field to fill, an attachment category the file lacks, its state. */
type CaseFileBlocker = {
  kind: "field" | "attachment" | "state";
  /** The field's key, the attachment category or the state. */
  key: string;
  message: string;
};

/** Reopening a finished or cancelled file. */
type ReopenOptions = {
  reason: string;
  /** The `open` stage it goes back to; default the type's first one. */
  stage?: string;
  version?: number;
};

/** A card on the stage board. */
type BoardCard = {
  id: string;
  version: number;
  title: string;
  reference: string;
  party: PartyRef | null;
  ownerUserId: string | null;
  plannedDate: string | null;
  /** True when the planned day is past and the file is still open or on hold. */
  late: boolean;
  stageEnteredAt: string;
  waiting: Waiting;
  /** The file's attachments in use, when the attachments port is wired; else null. */
  attachments: number | null;
};

/** A column of the stage board: one stage of the type. */
type BoardColumn = {
  stage: string;
  label: string;
  state: CaseFileState;
  tone: Tone;
  final: boolean;
  /** Every file in the stage, however many cards the column holds. */
  count: number;
  /** Open stages: the longest waiting first; final ones: the most recently closed first. */
  cards: BoardCard[];
};

/** The stage board of a file type. */
type Board = {
  type: { code: string; label: string };
  columns: BoardColumn[];
  /** Files of the type in a state without a stage of the type's (a stage taken out); rare. */
  unstaged: number;
};

/** A board request. */
type BoardQuery = {
  ownerUserId?: string | null;
  search?: string;
  /** Cards per column, 1–500; default 50 (the rest by `files.list`). */
  limit?: number;
  /** Whether the `done` and `cancelled` columns are filled; default true. */
  includeClosed?: boolean;
};

/** A stage of a file's timeline: planned and actual. */
type TimelineStage = {
  stage: string;
  label: string;
  state: CaseFileState;
  /** The day the stage is planned to be reached (`files.planStage`), or null. */
  plannedDate: string | null;
  /** The last time the file entered the stage, or null when it never did. */
  enteredAt: string | null;
  /** When it left the stage after that, or null (it is there now, or never was). */
  leftAt: string | null;
  current: boolean;
  /** Reached after the planned day, or not reached while the planned day is past. */
  late: boolean;
};

/** A task added to a file by hand. */
type FileTaskInput = {
  title: string;
  description?: string;
  /** `YYYY-MM-DD`, or null. */
  dueDate?: string | null;
  /** Default the file's owner. */
  assigneeUserId?: string | null;
};

/** The task statuses `files.tasks` reads. */
type FileTaskStatus = "open" | "done" | "cancelled" | "all";

/**
 * The tasks of `@handijitcom/domain-reminder` the service reads and writes, synchronously and in
 * the caller's transaction: `createSqliteReminderStore({ context })` fits as it is.
 */
type CaseFileTaskPort = Pick<SyncReminderStore, "tasks" | "getTask" | "apply">;

/**
 * The documents of `@handijitcom/domain-attachment` the service reads and copies:
 * `createAttachmentStore(context)` fits as it is.
 */
type CaseFileAttachmentPort = Pick<
  AttachmentRecords,
  "listDocuments" | "countDocuments" | "copyDocuments"
>;

/** The documents of a file, as `domain-attachment` lists them. */
type CaseFileDocuments = ReturnType<AttachmentRecords["listDocuments"]>;

/** The host's values of the fields it lets a stage ask for, besides the file's own. */
type CaseFileHostValues = (
  file: CaseFile
) => Readonly<Record<string, JsonValue>>;

/** The service: file types and their stages, files and the board. */
type CaseFileService = {
  fileTypes: {
    /** Makes or changes the type `code` with its stages (its stage set in workflow). */
    define: (code: string, input: FileTypeInput) => FileType;
    get: (code: string) => FileType | null;
    /** The live types by label (Turkish order), then code. */
    list: () => FileType[];
    /** Removes a type no file has; `typeInUse` otherwise. */
    remove: (code: string) => void;
  };
  files: {
    save: (input: FileInput) => CaseFile;
    get: (id: string) => CaseFile | null;
    list: (query?: FileQuery) => FilePage;
    /** Moves the file to a stage of its type, inside its state or into another. */
    move: (id: string, stage: string, options?: MoveOptions) => CaseFile;
    board: (type: string, query?: BoardQuery) => Board;
    /** Closes the file as done with a link to the record it became (an opportunity won). */
    convert: (id: string, options?: ConvertOptions) => ConvertResult;
    reopen: (id: string, options: ReopenOptions) => CaseFile;
    remove: (id: string, version: number) => CaseFile;
    restore: (id: string, version: number) => CaseFile;
    /** Sets (or with null clears) the day a stage is planned to be reached. */
    planStage: (id: string, stage: string, plannedDate: string | null) => void;
    timeline: (id: string) => TimelineStage[];
    /** The file's ledger in `@handijitcom/workflow`, oldest first. */
    history: (id: string) => readonly TransitionRecord[];
    /** The file's tasks (`domain-reminder`); `tasksUnavailable` without the port. */
    tasks: (id: string, status?: FileTaskStatus) => Task[];
    addTask: (id: string, input: FileTaskInput) => Task;
    /** The file's attachments (`domain-attachment`); `attachmentsUnavailable` without the port. */
    attachments: (id: string) => CaseFileDocuments;
  };
};

export type {
  Board,
  BoardCard,
  BoardColumn,
  BoardQuery,
  CaseFile,
  CaseFileAttachmentPort,
  CaseFileBlocker,
  CaseFileDocuments,
  CaseFileHostValues,
  CaseFileService,
  CaseFileState,
  CaseFileTaskPort,
  Conversion,
  ConvertOptions,
  ConvertResult,
  FileInput,
  FilePage,
  FileQuery,
  FileTaskInput,
  FileTaskStatus,
  FileType,
  FileTypeInput,
  FileTypeStage,
  MoveOptions,
  PartyRef,
  RecordRef,
  ReopenOptions,
  StageInput,
  StageTaskTemplate,
  StageTaskTemplateInput,
  TaskAssignee,
  TimelineStage,
  Waiting,
};
