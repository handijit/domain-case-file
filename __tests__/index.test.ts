import { describe, expect, test } from "vitest";

import * as pure from "../lib/index";
import * as sqlite from "../lib/sqlite";

const names = (module: object): string[] => Object.keys(module).sort();

// The sentinel of the public contract: a name that appears or disappears here is a release
// decision (minor or major), never an accident.
describe("the public API", () => {
  test("sentinel: the pure entry exports exactly its documented names", () => {
    expect(names(pure)).toEqual(
      [
        "CASE_FILE_ERROR_REVIVERS",
        "CASE_FILE_METHODS",
        "CASE_FILE_PERMISSIONS",
        "CASE_FILE_REFUSAL_CODES",
        "CASE_FILE_REOPEN_PERMISSION",
        "CASE_FILE_STATES",
        "CASE_FILE_TEXTS",
        "CASE_FILE_TYPE",
        "CASE_FILE_WORKFLOW",
        "CASE_FILE_WRITE_METHODS",
        "CaseFileError",
        "DEFAULT_BOARD_LIMIT",
        "DEFAULT_LIMIT",
        "DEFAULT_WAIT_DAYS",
        "FILE_TYPE_TYPE",
        "FINAL_STATES",
        "LIMITS",
        "MAX_DAYS",
        "MAX_LIMIT",
        "OWN_FIELDS",
        "RECORD_TYPE",
        "REVISIT_FIELD",
        "STAGE_KEY",
        "STAGE_PLAN_TYPE",
        "TYPE_CODE",
        "caseFileError",
        "checkFileType",
        "createCaseFileClient",
        "createCaseFileDispatcher",
        "createCaseFileWorkflow",
        "dayOf",
        "fillText",
        "isCaseFileError",
        "isCaseFileMethod",
        "mergeCaseFileTexts",
        "reviveCaseFileError",
        "transitionBetween",
        "waitingOf",
      ].sort()
    );
  });

  test("sentinel: the sqlite entry exports exactly its documented names", () => {
    expect(names(sqlite)).toEqual(
      [
        "CASE_FILE_MODULE",
        "CASE_FILE_SCHEMA_SQL",
        "CASE_FILE_SCHEMA_STEPS",
        "CASE_FILE_SCHEMA_VERSION",
        "CASE_FILE_TABLES",
        "caseFileSchemaVersion",
        "createCaseFileService",
        "migrateCaseFileSchema",
      ].sort()
    );
  });

  test("the lists are frozen", () => {
    expect(Object.isFrozen(pure.CASE_FILE_STATES)).toBe(true);
    expect(Object.isFrozen(pure.OWN_FIELDS)).toBe(true);
    expect(Object.isFrozen(pure.LIMITS)).toBe(true);
    expect(Object.isFrozen(pure.CASE_FILE_METHODS)).toBe(true);
    expect(Object.isFrozen(pure.CASE_FILE_WRITE_METHODS)).toBe(true);
    expect(Object.isFrozen(pure.CASE_FILE_REFUSAL_CODES)).toBe(true);
    expect(pure.FINAL_STATES.has("done")).toBe(true);
    expect(pure.FINAL_STATES.has("open")).toBe(false);
  });
});
