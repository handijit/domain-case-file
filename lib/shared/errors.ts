import { isServiceError, ServiceError } from "@handijitcom/data";
import type {
  FieldIssue,
  JsonValue,
  ServiceErrorOptions,
  ServiceFailure,
} from "@handijitcom/data";

import type { CaseFileBlocker } from "../types/model";
import { fillText } from "./texts";
import type { CaseFileTexts } from "./texts";

/**
 * Why an operation was refused, in the refusal codes every package shares (ORTAK §10):
 *
 * - `INVALID`: an input to correct (`fields` names each field and what to do), also a stage move
 *   that asks a reason none was given for (`reasonRequired`).
 * - `NOT_FOUND`: the file, the file type or the stage of the type does not exist (any more).
 * - `WRONG_STATUS`: the file was linked to a record already (`alreadyConverted`) or is not open
 *   or on hold (`notConvertible`).
 * - `BLOCKED`: something stands in the way: the stage's conditions (`blocked`, with
 *   `details.blockers`), a type that still has files (`typeInUse`), a port the program did not
 *   wire (`tasksUnavailable`, `attachmentsUnavailable`).
 * - `FORBIDDEN`: no signed-in user to name in the flow's ledger (`noActor`).
 *
 * `details.reason` names the refusal (`CaseFileRefusal`). The flow's own refusals come as
 * `@handijitcom/workflow`'s `WorkflowError`, a stale `version` as data's `VERSION_CONFLICT`.
 */
type CaseFileErrorCode =
  "INVALID" | "NOT_FOUND" | "WRONG_STATUS" | "BLOCKED" | "FORBIDDEN";

/** The code of each refusal (`details.reason`). */
const CASE_FILE_REFUSAL_CODES = Object.freeze({
  invalid: "INVALID",
  reasonRequired: "INVALID",
  notFound: "NOT_FOUND",
  typeNotFound: "NOT_FOUND",
  unknownStage: "NOT_FOUND",
  alreadyConverted: "WRONG_STATUS",
  notConvertible: "WRONG_STATUS",
  blocked: "BLOCKED",
  typeInUse: "BLOCKED",
  tasksUnavailable: "BLOCKED",
  attachmentsUnavailable: "BLOCKED",
  noActor: "FORBIDDEN",
} as const satisfies Record<keyof CaseFileTexts["errors"], CaseFileErrorCode>);

/** The refusal behind an error, in its `details.reason`. */
type CaseFileRefusal = keyof typeof CASE_FILE_REFUSAL_CODES;

/**
 * A refusal with a sentence for the user (`message`, Turkish by default, from the program's
 * texts), a `code` (ORTAK §10), the fields to correct and `details` (with `reason`, and
 * `blockers` when a stage's conditions stand in the way): `@handijitcom/data`'s `ServiceError`,
 * so the data process's bridge carries it to a screen whole. A programmer's mistake is a
 * `TypeError` instead.
 */
class CaseFileError extends ServiceError<CaseFileErrorCode> {
  constructor(
    message: string,
    code: CaseFileErrorCode,
    options: ServiceErrorOptions = {}
  ) {
    super(message, code, options);
    this.name = "CaseFileError";
  }
}

/** True for a `CaseFileError`, also one from another copy of this package or process. */
const isCaseFileError = (value: unknown): value is CaseFileError =>
  isServiceError(value, "CaseFileError");

/**
 * A `CaseFileError` for a refusal (`reason`, a sentence of `texts.errors`): its sentence with the
 * values filled in, the refusal's code, the fields to correct and `details.reason`; the blockers
 * given become fields too and `details.blockers`.
 */
const caseFileError = (
  texts: CaseFileTexts,
  reason: CaseFileRefusal,
  values: Readonly<Record<string, string | number>> = {},
  {
    fields = [],
    blockers = [],
  }: {
    fields?: readonly FieldIssue[];
    blockers?: readonly CaseFileBlocker[];
  } = {}
): CaseFileError => {
  const details: Record<string, JsonValue> = { reason };
  if (blockers.length > 0)
    details.blockers = blockers.map((each) => ({ ...each }));
  return new CaseFileError(
    fillText(texts.errors[reason], values),
    CASE_FILE_REFUSAL_CODES[reason],
    {
      fields: [
        ...fields,
        ...blockers.map((each) => ({ field: each.key, message: each.message })),
      ],
      details,
    }
  );
};

/** A `CaseFileError` rebuilt from a failure that crossed a process (data's service client). */
const reviveCaseFileError = (failure: ServiceFailure): CaseFileError =>
  new CaseFileError(failure.message, failure.code as CaseFileErrorCode, {
    fields: failure.fields,
    details: failure.details,
  });

export {
  CASE_FILE_REFUSAL_CODES,
  CaseFileError,
  caseFileError,
  isCaseFileError,
  reviveCaseFileError,
};
export type { CaseFileErrorCode, CaseFileRefusal };
