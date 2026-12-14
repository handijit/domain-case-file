import { DatabaseSync } from "node:sqlite";

import { migrateDataTables } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import {
  CASE_FILE_MODULE,
  CASE_FILE_SCHEMA_SQL,
  CASE_FILE_SCHEMA_STEPS,
  CASE_FILE_SCHEMA_VERSION,
  CASE_FILE_TABLES,
  caseFileSchemaVersion,
  migrateCaseFileSchema,
} from "../../lib/sqlite";

const columnsOf = (db: DatabaseSync, table: string): string[] =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(
    (column) => column.name
  );

describe("the schema", () => {
  test("is one step that migrates once", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    expect(caseFileSchemaVersion(db)).toBe(0);
    expect(migrateCaseFileSchema(db)).toEqual({ from: 0, to: 1 });
    expect(migrateCaseFileSchema(db)).toEqual({ from: 1, to: 1 });
    expect(caseFileSchemaVersion(db)).toBe(CASE_FILE_SCHEMA_VERSION);
    expect(CASE_FILE_SCHEMA_STEPS).toEqual([CASE_FILE_SCHEMA_SQL]);
    expect(Object.isFrozen(CASE_FILE_SCHEMA_STEPS)).toBe(true);
    expect(
      migrateCaseFileSchema(db, {
        transaction: <T>(work: () => T): T => work(),
      })
    ).toEqual({ from: 1, to: 1 });
  });

  test("makes the columns the table declarations name", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    migrateCaseFileSchema(db);
    for (const table of [
      CASE_FILE_TABLES.fileType,
      CASE_FILE_TABLES.file,
      CASE_FILE_TABLES.stagePlan,
    ]) {
      const declared = Object.keys(table.columns).sort();
      expect(columnsOf(db, table.name).sort()).toEqual(
        [
          ...declared,
          "id",
          "version",
          "created_at",
          "updated_at",
          "deleted_at",
          ...(table.search.length > 0 ? ["search"] : []),
        ].sort()
      );
    }
  });

  test("is a domain module of its own for the engine's chain", () => {
    expect(CASE_FILE_MODULE).toMatchObject({
      name: "casefile",
      layer: "domain",
      steps: CASE_FILE_SCHEMA_STEPS,
      after: [],
    });
    expect(CASE_FILE_MODULE.tables.map((table) => table.name)).toEqual([
      "casefile_type",
      "casefile_file",
      "casefile_stage_plan",
      "casefile_schema",
    ]);
    expect(Object.isFrozen(CASE_FILE_MODULE)).toBe(true);
  });
});
