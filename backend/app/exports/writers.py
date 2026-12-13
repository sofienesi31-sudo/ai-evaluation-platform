"""Serialise export records to CSV, JSON or JSON Lines."""

import csv
import io
import json
from collections.abc import Iterable
from datetime import date, datetime
from enum import StrEnum
from uuid import UUID


class ExportFormat(StrEnum):
    CSV = "csv"
    JSON = "json"
    JSONL = "jsonl"

    @property
    def media_type(self) -> str:
        return {
            "csv": "text/csv; charset=utf-8",
            "json": "application/json",
            "jsonl": "application/x-ndjson",
        }[self.value]


# Cells starting with these characters can be interpreted as formulas by spreadsheet
# applications (CSV/formula injection). Prefixing a quote makes them plain text.
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def csv_safe(value: object) -> object:
    if isinstance(value, str) and value.startswith(_FORMULA_PREFIXES):
        return "'" + value
    return value


def _default(value: object) -> object:
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    raise TypeError(f"Cannot serialise {type(value).__name__}")


def to_json(records: list[dict]) -> str:
    return json.dumps(records, ensure_ascii=False, indent=2, default=_default)


def to_jsonl(records: Iterable[dict]) -> str:
    return "".join(json.dumps(r, ensure_ascii=False, default=_default) + "\n" for r in records)


def to_csv(rows: Iterable[dict], columns: list[str]) -> str:
    buffer = io.StringIO()
    # A UTF-8 byte-order mark makes Excel detect the encoding (Arabic, accents) correctly.
    buffer.write("\ufeff")
    writer = csv.DictWriter(
        buffer, fieldnames=columns, extrasaction="ignore", lineterminator="\r\n"
    )
    writer.writeheader()
    for row in rows:
        writer.writerow(
            {
                k: csv_safe(_default(v) if isinstance(v, datetime | UUID) else v)
                for k, v in row.items()
            }
        )
    return buffer.getvalue()
