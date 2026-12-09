# 1차 H — Preview 도형 흐름도 PNG 설계 메모 (2026-12-10)

정본은 넘김 MD H(저장소 밖, 사용자 결정 Q08-1~3 — 다시 묻지 않는다). 이 메모는 MD가 비워 둔 곳만 정한다. 브랜치 `feat/preview-drawing-png`, v2.3.15.

## 정한 빈 곳

1. **경로** — 원본 파일 읽기와 같은 꼴로 `/api/documents/{document_id}/drawings` · `/api/documents/{document_id}/drawings/{key}.png`(MD의 `/bundles/{id}/documents/…` 대신 — 지금 문서 경로가 묶음 아래가 아니다). 의존성은 `_require_member`(구성원만, `bundle.admin` 제외 — 원본 파일과 같다).
2. **key = 그 문서 마지막 추출의 블록 `seq`**(문서 안에서 하나, 다시 읽기 · 손질과 상관없이 추출이 같으면 같다). 목록은 `signals["drawing"]`이 있는 그림 블록만, 차례는 seq.
3. **목록 행** = `{key, xml_path, index, w, h}` — `index`는 같은 `xml_path` 문단 안에서 몇 번째 도형 그림인지(0부터, 한 문단에 둘 이상일 수 있다). w · h는 EMU 그대로.
4. **PNG** — `drawing_image.render_drawing_png`(v1 그대로)를 `asyncio.to_thread`로. 신호가 없거나 `ValueError`면 404 `drawing_not_found`(새 거절 코드 — 프런트 `rule.drawing_not_found` en · ko). 헤더 `Cache-Control: no-store` · `nosniff`. 저장 · 캐시 없음(그릴 때마다 — 실사례 100~200ms).
5. **화면 표지** — 그리기 전 xml에서 목록 행의 문단(PartWalker로 `xml_path`)을 찾아 그 안 `index`번째 도형 덩이(`mc:AlternateContent` 가운데 Choice에 `wpc:wpc` · `wpg:wgp`가 든 것, 없으면 그것을 든 `w:drawing`의 run 안 자리)를 책갈피 `sopadraw_<key>`로 바꾼다(`HEAD_ROW_MARK` 꼴). 그린 뒤 표지를 w · h(EMU ÷ 9525 px) 고정 크기 상자로 바꾸고, **쪽 나누기 전에** 크기를 박는다. 그림은 그 뒤 `apiFetch`로 받아 상자 안 `<img>`(blob 주소 — 그린 원본을 버릴 때 함께 거둔다).
6. **실패**(404 · 끊김) — 같은 크기 빗금 상자(메타파일 실패 상자와 같은 꼴) + "Shape flowchart — open the original Word" + [Download original](Preview 머리의 원본 받기와 같은 길). **꼬리표** — 그림 오른쪽 위 `Simplified` / `간이 그림`, 올리면 설명(그림자 뿌리 안이라 React 툴팁 대신 같은 판의 위임 툴팁 길 — 브라우저 `title` 금지).
7. 목록이 비면(도형 그림 없는 문서) 표지 · 요청 없음 — 지금 그리기와 같다.

## 범위 밖

MD H §7 그대로(Tree 작은 그림 · docx-preview 고치기 · Excel 그림).
