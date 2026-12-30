# 새 설정 값을 둘 자리

| 갈래 | 자리 |
|---|---|
| 배포마다 다름 | `.env.example` + Settings + compose `environment:`(루트 CLAUDE.md "새 env") |
| 코드 없이 조정할 값 | `.env.example` + Settings(서버에서도 바꾸려면 compose까지) |
| 업무 상수(바꾸면 핵심 규칙이 바뀐다) | Settings 기본값만, env로 내보이지 않는다 |

같은 값을 모듈 상수와 Settings에 함께 두지 않는다.
