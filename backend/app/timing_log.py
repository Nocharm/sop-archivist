"""앱 로그("app.*")를 INFO로 켜고, 측정 로그("app.timing")는 JSON 한 줄로 따로 찍는다."""

import json
import logging

TIMING_LOGGER = "app.timing"
APP_LOGGER = "app"
APP_LOG_FORMAT = "%(asctime)s %(levelname)s %(name)s %(message)s"  # uvicorn 로그 옆에서 읽기 좋은 한 줄
# 허용한 숫자 키만 찍는다 — 모르는 extra·이름·원문이 섞여 나가지 않게
TIMING_KEYS = (
    "bundle_id", "total_ms", "dump_ms", "run_ms", "unit_count", "target_count",
    # Space 미리보기(F12-R1): 스냅숏 읽기 · 시트 짓기 · JSON 만들기(serialize_ms — 네트워크 전송은 들지 않는다)와 그 문서 · 줄 수
    "document_id", "row_count", "load_ms", "build_ms", "serialize_ms",
)


class TimingFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        fields = {key: getattr(record, key) for key in TIMING_KEYS if isinstance(getattr(record, key, None), (int, float))}
        return json.dumps({"msg": record.getMessage(), **fields}, ensure_ascii=False)


def configure_timing_log() -> None:
    """backend 시작 때 한 번 부른다 — 여러 번 불러도 핸들러는 각각 하나.

    루트 로거는 WARNING이라 `app.*`의 INFO가 버려지므로 `app`에 INFO와 핸들러를 단다.
    `app.timing`은 자기 JSON 핸들러만 쓰고 `app` 핸들러로 올라가지 않는다(두 번 찍힘 방지).
    """
    app_logger = logging.getLogger(APP_LOGGER)
    app_logger.setLevel(logging.INFO)
    if not any(getattr(handler, "_app_log_handler", False) for handler in app_logger.handlers):
        app_handler = logging.StreamHandler()
        app_handler.setFormatter(logging.Formatter(APP_LOG_FORMAT))
        app_handler._app_log_handler = True  # type: ignore[attr-defined]  # 시험 · 재호출이 우리 핸들러를 알아보는 표시
        app_logger.addHandler(app_handler)
    logger = logging.getLogger(TIMING_LOGGER)
    logger.setLevel(logging.INFO)
    logger.propagate = False
    if any(isinstance(handler.formatter, TimingFormatter) for handler in logger.handlers):
        return
    handler = logging.StreamHandler()
    handler.setFormatter(TimingFormatter())
    logger.addHandler(handler)
