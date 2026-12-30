"""표 · 그림 캡션 머리를 읽는 정규식."""

import re

# 캡션 머리: 숫자 바로 뒤에 조사가 오면("표 1에") 캡션이 아니다. 알려진 틈 "표 1 에 따라"는 그대로 둔다.
# 괄호로 감싼 꼴(<표 1> · [Table 3] · (표 2))과 줄표 꼴(표-1 · Table-1)도 머리다 — 닫는 괄호는 머리에 든다.
_CAPTION_TAIL = r"(?:\s*[>\]])?(?=$|[\s.:)\-–—])"
FIGURE_CAPTION_RE = re.compile(r"^[<\[(]?\s*(?:그림|Figure|Fig)\s*[.\-]?\s*(\d+)" + _CAPTION_TAIL)
TABLE_CAPTION_RE = re.compile(r"^[<\[(]?\s*(?:표|Table)\s*[.\-]?\s*(\d+)" + _CAPTION_TAIL)
