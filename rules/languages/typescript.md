# TypeScript · React

- named export만(Next가 요구하는 페이지 · 레이아웃 제외), 파일 이름은 kebab-case. 객체 꼴은 `interface`. 파일 맨 위에 역할 한 줄 주석.
- 함수 이름은 동사로 시작한다(`get` `build` `parse` `apply` …), 참거짓은 `is` · `has` · `should` · `can`. 이벤트는 부르는 쪽 `handle…`, prop은 `on…`.
- 이펙트 안에서 최신 값을 읽을 때는 ref 미러가 아니라 `useEffectEvent`(`docs/lessons/react-ts-patterns.md` §7). `<Activity mode="hidden">`은 숨은 동안 이펙트를 멈춘다 - 쓰기 전에 §8의 함정 셋을 본다.
