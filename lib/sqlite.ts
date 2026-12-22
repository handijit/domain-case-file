// The data process's entry: the module's tables (one schema step, `CASE_FILE_MODULE` for an
// engine's migration chain) and the service over the host's data context. It loads where
// `node:sqlite` runs and reaches the pure entry by the package's published name.
export {
  CASE_FILE_MODULE,
  CASE_FILE_SCHEMA_SQL,
  CASE_FILE_SCHEMA_STEPS,
  CASE_FILE_SCHEMA_VERSION,
  caseFileSchemaVersion,
  migrateCaseFileSchema,
} from "./sqlite/schema";
export type { MigrateCaseFileOptions } from "./sqlite/schema";
export { createCaseFileService } from "./sqlite/service";
export type { CaseFileEngine, CaseFileServiceOptions } from "./sqlite/service";
export type { SubjectMove, SubjectMover } from "./sqlite/subject-move";
export { CASE_FILE_TABLES } from "./sqlite/tables";
