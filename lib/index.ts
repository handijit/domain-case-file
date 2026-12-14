// The pure entry: the module's lists, texts and errors, the core flow and its permission, the
// check of a file type, the waiting days and colour of a card, and the bridge a screen reaches
// the service with. It loads in every process and keeps no day rules of its own:
// `@handijitcom/date` counts the days, `@handijitcom/workflow` compiles the flow,
// `@handijitcom/access` declares the permission and `@handijitcom/data` gives its error class.
export {
  CASE_FILE_REOPEN_PERMISSION,
  CASE_FILE_STATES,
  CASE_FILE_TYPE,
  DEFAULT_BOARD_LIMIT,
  DEFAULT_LIMIT,
  DEFAULT_WAIT_DAYS,
  FILE_TYPE_TYPE,
  FINAL_STATES,
  LIMITS,
  MAX_DAYS,
  MAX_LIMIT,
  OWN_FIELDS,
  RECORD_TYPE,
  REVISIT_FIELD,
  STAGE_KEY,
  STAGE_PLAN_TYPE,
  TYPE_CODE,
} from "./shared/constants";
export {
  CASE_FILE_REFUSAL_CODES,
  CaseFileError,
  caseFileError,
  isCaseFileError,
  reviveCaseFileError,
} from "./shared/errors";
export type { CaseFileErrorCode, CaseFileRefusal } from "./shared/errors";
export { checkFileType } from "./shared/file-type";
export type { CheckedFileType, FileTypeContext } from "./shared/file-type";
export {
  CASE_FILE_PERMISSIONS,
  CASE_FILE_WORKFLOW,
  createCaseFileWorkflow,
  transitionBetween,
} from "./shared/flow";
export type { CaseFileTransition } from "./shared/flow";
export {
  CASE_FILE_ERROR_REVIVERS,
  CASE_FILE_METHODS,
  CASE_FILE_WRITE_METHODS,
  createCaseFileClient,
  createCaseFileDispatcher,
  isCaseFileMethod,
} from "./shared/methods";
export type {
  CaseFileActing,
  CaseFileClient,
  CaseFileMethod,
} from "./shared/methods";
export { CASE_FILE_TEXTS, fillText, mergeCaseFileTexts } from "./shared/texts";
export type { CaseFileTextOverrides, CaseFileTexts } from "./shared/texts";
export { dayOf, waitingOf } from "./shared/waiting";
export type { WaitingInput } from "./shared/waiting";
export type * from "./types/model";
