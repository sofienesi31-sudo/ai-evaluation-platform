"""Parse and validate uploaded JSON / JSONL datasets.

Uploaded files are untrusted: they are decoded strictly as UTF-8, parsed with the
standard `json` module (never evaluated), size- and count-limited, and every record is
validated before anything is written. Nothing in a dataset is ever executed.
"""

import json
from collections import Counter
from dataclasses import dataclass, field
from enum import StrEnum

from pydantic import ValidationError

from app.importers.schema import DatasetRecord

MAX_RECORDS = 5000
MAX_REPORTED_ERRORS = 50


class ImportFormat(StrEnum):
    JSON = "json"
    JSONL = "jsonl"


class DatasetFileError(Exception):
    """The file as a whole is unusable (wrong type, encoding or top-level structure)."""


@dataclass
class RecordError:
    location: str
    message: str
    position: int = 0  # line or record number, for ordering


@dataclass
class ParseResult:
    records: list[DatasetRecord] = field(default_factory=list)
    errors: list[RecordError] = field(default_factory=list)
    errors_truncated: bool = False

    def add_error(self, location: str, message: str) -> None:
        if len(self.errors) < MAX_REPORTED_ERRORS:
            position = int(location.rsplit(" ", 1)[-1]) if location[-1:].isdigit() else 0
            self.errors.append(RecordError(location, message, position))
        else:
            self.errors_truncated = True

    @property
    def ok(self) -> bool:
        return not self.errors


def detect_format(filename: str | None) -> ImportFormat:
    name = (filename or "").lower()
    if name.endswith(".jsonl") or name.endswith(".ndjson"):
        return ImportFormat.JSONL
    if name.endswith(".json"):
        return ImportFormat.JSON
    raise DatasetFileError("Upload a .json or .jsonl file")


def _decode(raw: bytes) -> str:
    try:
        return raw.decode("utf-8-sig")  # tolerate a byte-order mark
    except UnicodeDecodeError as exc:
        raise DatasetFileError(f"File is not valid UTF-8 (byte {exc.start})") from None


def _format_validation_error(exc: ValidationError) -> str:
    parts = []
    for err in exc.errors():
        where = ".".join(str(p) for p in err["loc"]) or "record"
        parts.append(f"{where}: {err['msg'].removeprefix('Value error, ')}")
    return "; ".join(parts)


def _raw_items(text: str, fmt: ImportFormat, result: ParseResult) -> list[tuple[str, object]]:
    if fmt is ImportFormat.JSONL:
        items = []
        for number, line in enumerate(text.splitlines(), start=1):
            if not line.strip():
                continue
            try:
                items.append((f"line {number}", json.loads(line)))
            except (json.JSONDecodeError, RecursionError) as exc:
                result.add_error(f"line {number}", f"invalid JSON: {getattr(exc, 'msg', exc)}")
        return items

    try:
        data = json.loads(text)
    except (json.JSONDecodeError, RecursionError) as exc:
        raise DatasetFileError(f"Invalid JSON: {getattr(exc, 'msg', exc)}") from None
    if isinstance(data, dict) and isinstance(data.get("tasks"), list):
        data = data["tasks"]
    if not isinstance(data, list):
        raise DatasetFileError('A .json dataset must be an array of tasks or {"tasks": [...]}')
    return [(f"record {i}", item) for i, item in enumerate(data, start=1)]


def parse_dataset(raw: bytes, fmt: ImportFormat | str) -> ParseResult:
    fmt = ImportFormat(fmt)
    result = ParseResult()
    items = _raw_items(_decode(raw), fmt, result)
    if not items and result.ok:
        raise DatasetFileError("The file contains no tasks")
    if len(items) > MAX_RECORDS:
        raise DatasetFileError(f"Too many tasks: {len(items)} (limit {MAX_RECORDS})")

    seen: dict[str, str] = {}
    for location, item in items:
        if not isinstance(item, dict):
            result.add_error(location, "each task must be a JSON object")
            continue
        try:
            record = DatasetRecord.model_validate(item)
        except ValidationError as exc:
            result.add_error(location, _format_validation_error(exc))
            continue
        if record.task_id in seen:
            result.add_error(
                location,
                f"duplicate task_id '{record.task_id}' (first seen at {seen[record.task_id]})",
            )
            continue
        seen[record.task_id] = location
        result.records.append(record)
    result.errors.sort(key=lambda e: e.position)
    return result


def summarise(records: list[DatasetRecord]) -> dict:
    return {
        "record_count": len(records),
        "categories": dict(Counter(r.category for r in records).most_common()),
        "languages": dict(Counter(r.language for r in records).most_common()),
    }
