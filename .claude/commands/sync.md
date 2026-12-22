---
description: 바뀐 파일 때문에 함께 고쳐야 할 설정 · 문서를 sync-checklist에서 찾아 맞춘다. `/sync all`이면 전체 항목을 점검한다.
---

`rules/backend/sync-checklist.md`의 표를 실제 코드와 대조해 어긋난 설정 · 문서를 맞춘다. 범위: $ARGUMENTS (비면 지금 바뀐 파일(`git status` · `git diff HEAD`)이 걸리는 행만, `all`이면 모든 행을 그 파일의 Sync order대로).

- 대상마다 맞는지 · 무엇이 어긋났는지를 먼저 보고하고, 고치기 전에 사용자 확인을 받는다. 커밋하지 않는다.
