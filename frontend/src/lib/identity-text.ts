// 같은 글 정규화 - backend app/sop/identity_text.py normalize_identity의 사본. 번호 · 글머리 · 공백 · 따옴표와 대시 모양 · 끝 마침표만
// 다른 두 글을 같은 글로 본다. 사례는 rule-cases.json identity_text(rule-cases.test.ts가 대조) - 규칙을 바꾸면 서버와 함께 고친다.
// 화면은 단위의 번호 칸 길이를 모르고 글만 견준다(서버의 number_len = 0) - 번호 칸으로 간 번호까지 떼는 판정은 서버가 준 후보를 쓴다.

// segment.INVISIBLE_CHARS - 틈이 아니라 없는 글자다
const INVISIBLE = /[\u200b\u200c\u200d\u2060\ufeff]/g;
// segment.is_blank_char(str.isspace())와 같다 - JS \s에는 Python isspace의 \x1c-\x1f · \x85가 없어 더한다
const BLANKS = /[\s\x1c-\x1f\x85]+/g;
const QUOTES_SINGLE = /[\u2018\u2019\u201a\u201b]/g;
const QUOTES_DOUBLE = /[\u201c\u201d\u201e\u201f]/g;
const DASHES = /[\u2010-\u2015\u2212]/g;
// 글머리 기호 - 뒤에 띄어쓰기가 없어도 뗀다. 줄표(-)는 띄어쓰기가 뒤따를 때만("-5 °C"는 부호다)
const BULLETS = "•·■▪◦●○□◆※*";
// segment.TYPED_NUMBER_RE("1.1" · "1.") - Python \d는 모든 십진 숫자라 \p{Nd}
const TYPED_NUMBER = /^(?:\p{Nd}+(?:\.\p{Nd}+)+\.?|\p{Nd}+\.)(?= |$)/u;
// 견줄 때만 떼는 앞머리 - "C-1" · "a)" · "(1)" · "가)" · "①". 대문자 머리만("pH-7"의 pH는 낱말), 글자 + 점("A. Smith")은 받지 않는다.
// 단계 라벨은 글자 하나 + 두 자리까지 - "TK-101" · "V-730"은 설비 번호라 글의 일부다
const LEAD_LABEL = /^(?:[A-Z]-[0-9]{1,2}(?:[.\-][0-9]{1,2})*\.?(?= |$)|\(?(?:[0-9]{1,3}|[A-Za-z]|[가나다라마바사아자차카타파하])\)|[①-⑳])/;

// 0으로 시작하는 소수("0.1 N 염산")는 값이라 떼지 않는다
const ZERO_DECIMAL = /^0\.[0-9]+$/;

/** 글 앞의 글머리 기호나 번호 하나를 뗀 나머지 - 없으면 null */
function dropLead(text: string): string | null {
  const head = text.slice(0, 1);
  if ((head !== "" && BULLETS.includes(head)) || (head === "-" && (text.length === 1 || text[1] === " "))) return text.slice(1).replace(/^ +/, "");
  const label = TYPED_NUMBER.exec(text) ?? LEAD_LABEL.exec(text);
  return label === null || ZERO_DECIMAL.test(label[0]) ? null : text.slice(label[0].length).replace(/^ +/, "");
}

/**
 * 견줄 글 - 앞 번호 · 글머리 기호, 앞뒤와 겹친 빈 글자, 따옴표 · 대시 모양, 끝 마침표 하나를 뗀다. 대소문자는 접지 않는다.
 * 떼면 아무것도 남지 않는 번호 · 기호는 글 그 자체라 그대로 둔다. 언어가 다른 글은 견주지 않는다(부르는 쪽이 언어를 먼저 가른다)
 */
export function normalizeIdentity(text: string): string {
  let body = text.replace(INVISIBLE, "").replace(QUOTES_SINGLE, "'").replace(QUOTES_DOUBLE, '"').replace(DASHES, "-").replace(BLANKS, " ").trim();
  for (let rest = dropLead(body); rest; rest = dropLead(body)) body = rest;
  return body.endsWith(".") && body.length > 1 ? body.slice(0, -1).replace(/ +$/, "") : body;
}
