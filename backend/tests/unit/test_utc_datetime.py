from datetime import UTC, datetime, timedelta, timezone

import pytest

from app.db.base import UTCDateTime

TYPE = UTCDateTime()


def test_naive_values_are_rejected_on_write():
    with pytest.raises(ValueError):
        TYPE.process_bind_param(datetime(2026, 1, 1), None)


def test_aware_values_are_converted_to_utc_on_write():
    paris = timezone(timedelta(hours=1))
    stored = TYPE.process_bind_param(datetime(2026, 1, 1, 13, 0, tzinfo=paris), None)
    assert stored == datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
    assert stored.utcoffset() == timedelta(0)


def test_naive_values_from_sqlite_are_tagged_utc_on_read():
    loaded = TYPE.process_result_value(datetime(2026, 1, 1, 12, 0), None)
    assert loaded.tzinfo is UTC


def test_none_passes_through():
    assert TYPE.process_bind_param(None, None) is None
    assert TYPE.process_result_value(None, None) is None
