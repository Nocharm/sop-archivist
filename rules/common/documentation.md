# 문서

- 로컬 명령은 bash와 PowerShell을 병기한다(로컬 검증 PC가 Windows다). 서버(리눅스) 전용 절차는 bash만.
- 제품 명세 셋(`docs/superpowers/specs/`의 `2026-12-03-sop-mapping-v2-design.md` · `2026-11-05-…-e2e-design.md` · `2026-11-04-…-baseline-design.md`)은 코드 · 문서가 `§X`로 참조하니 옮기거나 이름을 바꾸지 않는다. `docs/design/*-design.md`는 소스 주석이 경로로 참조한다 - 옮기거나 지우면 `git grep "docs/design/"`로 참조도 고친다.
- 새 문서는 `docs/`의 카테고리 폴더에 넣고 `docs/README.md` 인덱스에 한 줄(폴더 구성 · 지우기 · 아카이브 정책도 거기).
