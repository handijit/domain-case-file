# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.1] - 2026-12-24

### Changed

- Works with `@handijitcom/domain-attachment` 2 (peer `^1.1.0 || ^2.0.0`). Its documents may be written down
  before their file is there: such a one does not meet a stage's `requiredAttachments`.

## [1.1.0] - 2026-12-22

### Added

- `moveSubject(type, fromId, toId, reason?)`: when two cards become one, moves the files' parties
  and the records they were converted to inside the merge's transaction (`SubjectMover`,
  `SubjectMove`).

## [1.0.1] - 2026-12-19

### Changed

- Works with `@handijitcom/domain-reminder` 2 (peer `^1.2.0 || ^2.0.0`): 2.0 removed the outbound
  message path and the delayed triggers (D43), nothing this package uses.

## [1.0.0] - 2026-12-14

First release under the `@handijitcom` scope: previously `@handijit/domain-case-file` 0.1.1,
unpublished and used by no program, rebuilt for the service engine's `sales` module (wave 2), the
file under `@handijitcom/domain-opportunity`. The two entries are `@handijitcom/domain-case-file`
and `/sqlite`. The archive build (on shims to the current peers) and this one were run side by
side on 14,000 random calls of the pure rules (waiting days, transitions, the type check, texts)
and 60 random SQLite worlds (7,126 service calls); with the names below mapped they differ only in
the type list's order (Turkish sort key instead of the binary label order).

### Changed

- **Renamed** to `@handijitcom/domain-case-file` on `@handijitcom/data` 2.1, `workflow` 1.1,
  `access` 1.1, `date` 1 and `tr` 1.1; `domain-reminder` 1.2 and `domain-attachment` 1.1 are
  optional peers (the tasks and attachments ports).
- Refusals use ORTAK §10's codes with `details.reason` (`CASE_FILE_REFUSAL_CODES`):
  `INVALID_INPUT` is `INVALID`, `TYPE_NOT_FOUND` and `UNKNOWN_STAGE` are `NOT_FOUND`,
  `TYPE_IN_USE`, `TASKS_UNAVAILABLE` and `ATTACHMENTS_UNAVAILABLE` are `BLOCKED`,
  `REASON_REQUIRED` is `INVALID`, `ALREADY_CONVERTED` and `NOT_CONVERTIBLE` are `WRONG_STATUS`,
  a missing user `FORBIDDEN` (`noActor`). The texts' `errors` are keyed by the reason.
- English names: `CASE_FILE_TEXTS`, `mergeCaseFileTexts`, `fillText`, `CASE_FILE_PERMISSIONS`,
  `CASE_FILE_METHODS`; the reopen permission is `casefile.file.reopen` (ORTAK §10).
- One schema step (`CASE_FILE_SCHEMA_SQL`, `CASE_FILE_MODULE`); the type list is in Turkish order
  of the labels (`label_sort`, `sortKeyTr`).

### Removed

- "Kayda çevir" for lawsuits, applications, scholarships and objections (engine document Ek A):
  the type's `convertLabel`, `convertTarget` and `convertStage`, and `files.conversionDraft`.
  `files.convert` stays: it closes the file in the asked or first done stage with the record it
  became (an opportunity won) and may copy its attachments there.
- The staged file's extras (Ek A): the sequential stage lock, a stage's default owner and due
  days, `files.assignStage` and the stage owner and due day on the board and the timeline; the
  stage plan keeps the planned day.
- A file's parent file (`parentId`).
- The `/testing` entry (memory stand-ins of the reminder and attachment stores) and
  `program-tools`' contract gate (D10).

### Fixed

- A board of more than 1,000 cards threw `domain-attachment`'s `TypeError` (its count takes at
  most 1,000 records); the counts are asked in parts of 500.
- A host field named like an `Object.prototype` member (`toString`) counted as filled when the
  host's values lacked it.

[Unreleased]: https://github.com/handijit/domain-case-file/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/handijit/domain-case-file/releases/tag/v1.0.0
