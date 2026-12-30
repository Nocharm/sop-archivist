# Python

- 모든 함수 서명에 인자 · 반환 타입. API 경계는 Pydantic, 안쪽 자료는 dataclass.
- 함수 이름은 동사로 시작한다(`get_` `build_` `parse_` `apply_` …), 참거짓은 `is_` · `has_` · `can_`. 파일 맨 위에 역할 한 줄 docstring.
- 의존성은 `requirements.txt`(운영, Dockerfile이 까는 것) · `requirements-dev.txt`(시험)로 나누고 버전을 고정한다. 새 의존성은 까닭을 적는다.
