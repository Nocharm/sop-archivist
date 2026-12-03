"""격리 추출 — 자식 프로세스의 시간 초과·죽음·예외와 보조 변환 실패가 결과에 어떻게 남는가."""

import asyncio
import multiprocessing

import pytest

from app.sop.extract import worker
from app.sop.extract.types import ExtractLimits
from tests import worker_targets
from tests.docx_factory import build_docx

LIMITS = ExtractLimits(
    max_unzipped_bytes=20 * 1024 * 1024,
    max_zip_entries=2000,
    max_compression_ratio=200,
    max_chars=100_000,
)
ALT_CHUNK_BODY = '<w:altChunk r:id="rIdAltChunk1"/><w:p><w:r><w:t>Synthetic</w:t></w:r></w:p>'


def test_parse_timeout_marks_failed() -> None:
    result = asyncio.run(
        worker.extract_in_subprocess(
            b"", "docx", LIMITS, timeout_s=1, memory_mb=2048, target=worker_targets.sleep_forever
        )
    )

    assert (result.outcome, result.code, result.result) == ("failed", "timeout", None)
    assert multiprocessing.active_children() == []


def test_child_crash_marks_failed() -> None:
    result = asyncio.run(
        worker.extract_in_subprocess(b"", "docx", LIMITS, timeout_s=30, memory_mb=2048, target=worker_targets.exit_hard)
    )

    assert (result.outcome, result.code) == ("failed", "crashed")
    assert multiprocessing.active_children() == []


def test_child_exception_keeps_only_the_class_name() -> None:
    result = asyncio.run(
        worker.extract_in_subprocess(
            b"", "docx", LIMITS, timeout_s=30, memory_mb=2048, target=worker_targets.raise_with_text
        )
    )

    assert (result.outcome, result.code, result.error_class) == ("failed", "parse_error", "ValueError")
    assert "secret" not in repr(result)  # 예외 메시지는 원문 글자를 담을 수 있다


@pytest.mark.parametrize(
    ("aux_target", "aux_error"),
    [
        (worker_targets.sleep_forever, "timeout"),
        (worker_targets.exit_hard, "crashed"),
        (worker_targets.raise_with_text, "ValueError"),
    ],
    ids=["timeout", "crashed", "exception"],
)
def test_aux_child_failure_keeps_the_main_result(aux_target: object, aux_error: str) -> None:
    result = asyncio.run(
        worker.extract_in_subprocess(
            b"", "docx", LIMITS, timeout_s=2, memory_mb=2048,
            target=worker_targets.return_tiny_result, aux_target=aux_target,
        )
    )

    assert (result.outcome, result.aux_markdown, result.aux_error) == ("ok", None, aux_error)
    assert result.result is not None and len(result.result.blocks) == 1
    assert multiprocessing.active_children() == []


def test_run_extraction_reports_rejections_without_raising() -> None:
    data = build_docx(ALT_CHUNK_BODY, alt_chunks=["<html><body>x</body></html>"])

    result = worker.run_extraction(data, "docx", LIMITS)

    assert (result.outcome, result.code, result.result) == ("rejected", "alt_chunk", None)
