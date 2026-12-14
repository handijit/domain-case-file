import { describe, expect, test } from "vitest";

import {
  CASE_FILE_ERROR_REVIVERS,
  CASE_FILE_METHODS,
  CASE_FILE_WRITE_METHODS,
  CaseFileError,
  createCaseFileClient,
  createCaseFileDispatcher,
  isCaseFileMethod,
} from "../../lib/index";
import { openWorld, PIPELINE } from "../support/case-file";

describe("the bridge", () => {
  test("names every method of the service once, the writes after the reads", () => {
    const { cases } = openWorld();
    const own = (["fileTypes", "files"] as const).flatMap((group) =>
      Object.keys(cases[group]).map((name) => `${group}.${name}`)
    );
    expect([...CASE_FILE_METHODS].sort()).toEqual(own.sort());
    expect(CASE_FILE_WRITE_METHODS[0]).toBe("fileTypes.define");
    expect(CASE_FILE_WRITE_METHODS).toHaveLength(10);
    expect(isCaseFileMethod("files.move")).toBe(true);
    expect(isCaseFileMethod("files.nope")).toBe(false);
    expect(isCaseFileMethod(5)).toBe(false);
    expect(Object.keys(CASE_FILE_ERROR_REVIVERS)).toEqual(["CaseFileError"]);
  });

  test("carries calls for the signed-in user and brings refusals back as errors", async () => {
    const { cases } = openWorld();
    const dispatcher = createCaseFileDispatcher(cases);
    const client = createCaseFileClient((method, args) =>
      dispatcher(method, args, "ayse")
    );
    const type = await client.fileTypes.define("sales", PIPELINE);
    expect(type.code).toBe("sales");
    const file = await client.files.save({ type: "sales", title: "Kombi" });
    expect((await client.files.move(file.id, "survey")).stage).toBe("survey");
    expect(await client.files.history(file.id)).toHaveLength(2);
    const refused = await client.files
      .save({ type: "other", title: "x" })
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(CaseFileError);
    expect(refused).toMatchObject({
      code: "NOT_FOUND",
      details: { reason: "typeNotFound" },
    });
    // No signed-in user: the service refuses with `noActor`.
    const anonymous = createCaseFileClient((method, args) =>
      dispatcher(method, args)
    );
    await expect(anonymous.fileTypes.list()).rejects.toMatchObject({
      code: "FORBIDDEN",
      details: { reason: "noActor" },
    });
  });

  test("refuses the writes of a read-only program", async () => {
    const { cases } = openWorld();
    const dispatcher = createCaseFileDispatcher(cases, {
      readOnly: () => true,
    });
    const client = createCaseFileClient((method, args) =>
      dispatcher(method, args, "ayse")
    );
    await expect(
      client.fileTypes.define("sales", PIPELINE)
    ).rejects.toMatchObject({ code: "READ_ONLY" });
    expect(await client.fileTypes.list()).toEqual([]);
  });
});
