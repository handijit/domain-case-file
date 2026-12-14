import { definePermissions } from "@handijitcom/access";
import type { PermissionRegistry } from "@handijitcom/access";
import { compileWorkflow } from "@handijitcom/workflow";
import type { Workflow } from "@handijitcom/workflow";

import type { CaseFileState } from "../types/model";
import {
  CASE_FILE_REOPEN_PERMISSION,
  CASE_FILE_TYPE,
  REVISIT_FIELD,
} from "./constants";
import { CASE_FILE_TEXTS, mergeCaseFileTexts } from "./texts";
import type { CaseFileTextOverrides } from "./texts";

/** The flow's transition keys. */
type CaseFileTransition =
  "hold" | "resume" | "complete" | "convert" | "cancel" | "reopen";

/**
 * The core flow of every case file (`casefile.file`), whatever its type: open, on hold (a day to
 * take it up again required), done (completed, or closed with a link to the record it became)
 * and cancelled; a finished file is reopened with a reason and `casefile.file.reopen`. A file
 * type's stages are the steps inside these four states (its stage set). A sector package may
 * layer the flow with workflow's `extendWorkflow` (adding conditions, never taking any away).
 */
const createCaseFileWorkflow = (
  overrides: CaseFileTextOverrides = {}
): Workflow => {
  const texts = mergeCaseFileTexts(overrides);
  const t = texts.transitions;
  return compileWorkflow({
    key: CASE_FILE_TYPE,
    subjectType: CASE_FILE_TYPE,
    label: texts.flow.label,
    initial: "open",
    states: [
      { key: "open", label: texts.states.open, tone: "info" },
      { key: "on_hold", label: texts.states.on_hold, tone: "warning" },
      { key: "done", label: texts.states.done, final: true, tone: "success" },
      {
        key: "cancelled",
        label: texts.states.cancelled,
        final: true,
        tone: "danger",
      },
    ],
    fields: { [REVISIT_FIELD]: texts.fields.revisitDate },
    transitions: [
      {
        key: "hold",
        label: t.hold,
        from: ["open"],
        to: "on_hold",
        requiredFields: [REVISIT_FIELD],
        reason: "optional",
      },
      { key: "resume", label: t.resume, from: ["on_hold"], to: "open" },
      {
        key: "complete",
        label: t.complete,
        from: ["open", "on_hold"],
        to: "done",
        reason: "optional",
      },
      {
        key: "convert",
        label: t.convert,
        from: ["open", "on_hold"],
        to: "done",
        reason: "optional",
      },
      {
        key: "cancel",
        label: t.cancel,
        from: ["open", "on_hold"],
        to: "cancelled",
        reason: "optional",
      },
      {
        key: "reopen",
        label: t.reopen,
        from: ["done", "cancelled"],
        to: "open",
        permissions: [CASE_FILE_REOPEN_PERMISSION],
        reason: "required",
      },
    ],
  });
};

/** The core flow with the package's Turkish texts. */
const CASE_FILE_WORKFLOW: Workflow = /* @__PURE__ */ createCaseFileWorkflow();

/** The package's permission in `@handijitcom/access`'s registry, for the engine to merge. */
const CASE_FILE_PERMISSIONS: PermissionRegistry =
  /* @__PURE__ */ definePermissions([
    {
      key: CASE_FILE_REOPEN_PERMISSION,
      label: CASE_FILE_TEXTS.permissions.reopen,
      group: CASE_FILE_TEXTS.permissions.group,
    },
  ]);

/**
 * The transition a stage move takes from one state to another; null when the states are the
 * same (a move inside the state) or no transition leads there (`convert` is never chosen by a
 * move: it is `files.convert`).
 */
const transitionBetween = (
  from: CaseFileState,
  to: CaseFileState
): CaseFileTransition | null => {
  if (from === to) return null;
  if (to === "on_hold") return from === "open" ? "hold" : null;
  if (to === "done")
    return from === "open" || from === "on_hold" ? "complete" : null;
  if (to === "cancelled")
    return from === "open" || from === "on_hold" ? "cancel" : null;
  return from === "on_hold" ? "resume" : "reopen";
};

export {
  CASE_FILE_PERMISSIONS,
  CASE_FILE_WORKFLOW,
  createCaseFileWorkflow,
  transitionBetween,
};
export type { CaseFileTransition };
