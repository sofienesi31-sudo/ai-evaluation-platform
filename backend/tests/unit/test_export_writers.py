import csv
import io
import json
from datetime import UTC, datetime

import pytest

from app.exports.writers import csv_safe, to_csv, to_json, to_jsonl


@pytest.mark.parametrize("value", ["=SUM(A1:A2)", "+1", "-2+3", "@cmd", "\tx", "\rx"])
def test_csv_safe_neutralises_formulas(value):
    assert csv_safe(value) == "'" + value


@pytest.mark.parametrize("value", ["plain", "", 5, -3, None, 2.5])
def test_csv_safe_leaves_other_values(value):
    assert csv_safe(value) == value


def test_to_csv_writes_bom_header_and_escapes_cells():
    text = to_csv(
        [{"a": "=1+1", "b": 'مرحبا, "quoted"', "c": datetime(2026, 1, 1, tzinfo=UTC)}],
        ["a", "b", "c"],
    )
    assert text.startswith("\ufeff")
    rows = list(csv.reader(io.StringIO(text.lstrip("\ufeff"))))
    assert rows == [["a", "b", "c"], ["'=1+1", 'مرحبا, "quoted"', "2026-01-01T00:00:00+00:00"]]


def test_json_writers_keep_unicode_and_dates():
    records = [{"x": "é", "when": datetime(2026, 1, 1, tzinfo=UTC)}, {"x": "ع"}]
    lines = to_jsonl(records).splitlines()
    assert [json.loads(line)["x"] for line in lines] == ["é", "ع"]
    assert "é" in to_json(records)  # not \u00e9
    assert json.loads(to_json(records))[0]["when"] == "2026-01-01T00:00:00+00:00"
