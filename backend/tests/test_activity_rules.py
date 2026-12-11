"""What a request records — exclusions, the problems group that survives switches, per-feature switches, read-like POSTs."""

from app.activity.rules import RecordingSetting, read_group, should_record

PARAGRAPHS = "/api/bundles/{bundle_id}/paragraphs"


def test_excluded_routes_are_never_recorded() -> None:
    assert not should_record("GET", "/api/me", 500, 9000, RecordingSetting())


def test_problems_are_kept_when_reads_are_off() -> None:
    off = RecordingSetting(disabled_groups=frozenset({"read"}))

    assert should_record("GET", PARAGRAPHS, 503, 10, off)
    assert should_record("GET", PARAGRAPHS, 200, 5000, off)  # 5초 = 느림(이상)
    assert not should_record("GET", PARAGRAPHS, 200, 4999, off)


def test_problems_group_off_still_records_its_own_group() -> None:
    off = RecordingSetting(disabled_groups=frozenset({"problems"}))

    assert should_record("POST", "/api/bundles/{bundle_id}/mappings/save", 500, 10, off)


def test_problems_group_off_drops_a_slow_read_when_reads_are_off_too() -> None:
    off = RecordingSetting(disabled_groups=frozenset({"problems", "read"}))

    assert not should_record("GET", PARAGRAPHS, 503, 10, off)


def test_feature_switch_turns_off_one_feature_only() -> None:
    off = RecordingSetting(disabled_features=frozenset({"original.view"}))

    assert not should_record("GET", "/api/documents/{document_id}/file", 200, 10, off)
    assert should_record("GET", "/api/bundles/{bundle_id}/export.xlsx", 200, 10, off)


def test_read_posts_count_as_reads() -> None:
    assert read_group("POST", "/api/bundles/{bundle_id}/recommendations") == "read"
    assert read_group("POST", "/api/bundles/{bundle_id}/mappings/save") == "write"
    assert read_group("DELETE", "<unmatched>") == "write"
