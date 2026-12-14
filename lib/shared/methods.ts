import {
  createServiceClient,
  createServiceDispatcher,
} from "@handijitcom/data";
import type { ServiceDispatcher, ServiceInvoke } from "@handijitcom/data";

import type { CaseFileService } from "../types/model";
import { reviveCaseFileError } from "./errors";

/**
 * The service as one flat list of methods, the form `@handijitcom/data`'s service bridge carries:
 * `<group>.<method>` for every method of `CaseFileService`.
 */
type CaseFileMethod =
  | `fileTypes.${keyof CaseFileService["fileTypes"] & string}`
  | `files.${keyof CaseFileService["files"] & string}`;

/** Every method a page may call, reads first. */
const CASE_FILE_METHODS: readonly CaseFileMethod[] = Object.freeze([
  "fileTypes.get",
  "fileTypes.list",
  "files.get",
  "files.list",
  "files.board",
  "files.timeline",
  "files.history",
  "files.tasks",
  "files.attachments",
  "fileTypes.define",
  "fileTypes.remove",
  "files.save",
  "files.move",
  "files.convert",
  "files.reopen",
  "files.remove",
  "files.restore",
  "files.planStage",
  "files.addTask",
] as const);

/** The methods that write: a read-only (expired) program refuses them. */
const CASE_FILE_WRITE_METHODS: readonly CaseFileMethod[] = Object.freeze(
  CASE_FILE_METHODS.slice(CASE_FILE_METHODS.indexOf("fileTypes.define"))
);

const METHOD_SET: ReadonlySet<string> = new Set(CASE_FILE_METHODS);

/** Whether a value names a method a page may call. */
const isCaseFileMethod = (value: unknown): value is CaseFileMethod =>
  typeof value === "string" && METHOD_SET.has(value);

/** The error revivers of the module's client: a `CaseFileError` comes back as one. */
const CASE_FILE_ERROR_REVIVERS = Object.freeze({
  CaseFileError: reviveCaseFileError,
});

type Promised<F> = F extends (...args: infer A) => infer R
  ? (...args: A) => Promise<R>
  : never;

/** The service as a page reaches it: the same groups and methods, answering with promises. */
type CaseFileClient = {
  fileTypes: {
    [Method in keyof CaseFileService["fileTypes"]]: Promised<
      CaseFileService["fileTypes"][Method]
    >;
  };
  files: {
    [Method in keyof CaseFileService["files"]]: Promised<
      CaseFileService["files"][Method]
    >;
  };
};

type Flat = Record<string, (...args: unknown[]) => unknown>;

/** The group and the member of a method's name. */
const partsOf = (method: CaseFileMethod): [string, string] =>
  method.split(".") as [string, string];

/** The flat view the bridge serves: `files.save` and the rest as one object's methods. */
const flatten = (service: CaseFileService): Flat => {
  const flat: Flat = {};
  for (const method of CASE_FILE_METHODS) {
    const [group, name] = partsOf(method);
    const part = (service as unknown as Record<string, Flat>)[group] as Flat;
    flat[method] = (...args) => (part[name] as Flat[string])(...args);
  }
  return flat;
};

/** Gathers a flat client back into its groups. */
const group = (flat: Flat): CaseFileClient => {
  const grouped: Record<string, Flat> = { fileTypes: {}, files: {} };
  for (const method of CASE_FILE_METHODS) {
    const [name, member] = partsOf(method);
    (grouped[name] as Flat)[member] = flat[method] as Flat[string];
  }
  return grouped as unknown as CaseFileClient;
};

/**
 * The renderer's half of the bridge (`@handijitcom/data`'s service client) over the program's
 * `invoke`: a refusal comes back as a `CaseFileError` with its code, fields and details; the
 * flow's own as workflow's error when the program registers workflow's revivers too.
 */
const createCaseFileClient = (invoke: ServiceInvoke): CaseFileClient =>
  group(
    createServiceClient<Flat, CaseFileMethod>({
      methods: CASE_FILE_METHODS,
      invoke,
      errors: CASE_FILE_ERROR_REVIVERS,
    })
  );

/** What the dispatcher needs: the service for one call's user (the engine's `as`). */
type CaseFileActing = { as: (actorId: string | null) => CaseFileService };

/**
 * Main's (or the data process's) half: answers a `CaseFileClient`'s calls with the service
 * acting for the call's context, the signed-in user's id the IPC handler passes (data's
 * `serveServiceOverIpc` `context`), never an id the page sent. Writes are refused while
 * `readOnly()` is true.
 */
const createCaseFileDispatcher = (
  engine: CaseFileActing,
  { readOnly }: { readOnly?: () => boolean } = {}
): ServiceDispatcher<string | null> =>
  createServiceDispatcher<Flat, CaseFileMethod, string | null>({
    methods: CASE_FILE_METHODS,
    service: (actorId) => flatten(engine.as(actorId ?? null)),
    writes: CASE_FILE_WRITE_METHODS,
    ...(readOnly === undefined ? {} : { readOnly }),
  });

export {
  CASE_FILE_ERROR_REVIVERS,
  CASE_FILE_METHODS,
  CASE_FILE_WRITE_METHODS,
  createCaseFileClient,
  createCaseFileDispatcher,
  isCaseFileMethod,
};
export type { CaseFileActing, CaseFileClient, CaseFileMethod };
