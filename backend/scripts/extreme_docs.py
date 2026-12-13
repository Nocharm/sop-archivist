"""Extreme synthetic DOCX for the worst-case UI seed (scripts/seed_v2_extremes.py) — texts at the lengths that only break layouts with
extreme data: a 1,800-char single sentence, a 300-char unbroken token, a 14-column table, a 100-char code, a very long heading,
255-char file names, many distinct icons. All text is made up. Local only (dev dependency python-docx).

    bash:       .venv/bin/python -m scripts.extreme_docs <folder>
    PowerShell: .venv\\Scripts\\python -m scripts.extreme_docs <folder>
"""

import sys
from io import BytesIO
from pathlib import Path

from docx.document import Document as DocxDocument
from PIL import Image, ImageDraw

from app.sop.ingest import MAX_FILE_NAME_CHARS
from scripts import synthetic_docx, synthetic_tobe
from scripts.demo_docs import DemoDocument

PREFIX = f"{synthetic_docx.FILE_PREFIX}EXT"  # every extreme file name starts with this — find them in lists with "EXT"
LONG_SENTENCE_CHARS = 1800  # one sentence, no inner full stop — the parser keeps it one line
UNBROKEN_CHARS = 300  # no spaces at all — tests overflow-wrap
CODE_CHARS = 100  # equipment / document code string, no spaces
HEADING_CHARS = 400  # heading text after the number — paragraph titles have no column limit (label is the number only)
TABLE_COLUMNS = 14
ICON_COUNT = 40  # distinct icon pictures (distinct MD5) in one document — bundle icon board and dictionary get long

_KO_WORDS = ("합성", "장비", "세척", "밸브", "노즐", "필터", "압력", "기록", "점검", "확인", "시료", "용액", "탱크", "배관", "온도", "습도")
_EN_WORDS = (
    "synthetic", "equipment", "cleaning", "valve", "nozzle", "filter", "pressure", "record", "inspection", "confirmation",
    "sample", "solution", "tank", "piping", "temperature", "humidity",
)


def fill_words(words: tuple[str, ...], length: int, *, seed: int = 0, sep: str = " ") -> str:
    """Words joined by sep, cut to exactly `length` chars (the cut never ends on a separator)."""
    parts: list[str] = []
    index = seed
    while len(sep.join(parts)) < length:
        parts.append(words[index % len(words)])
        index += 3
    text = sep.join(parts)[:length]
    return text if not text.endswith(sep) else text[:-1] + words[0][0]


def make_ko(length: int, seed: int = 0) -> str:
    return fill_words(_KO_WORDS, length, seed=seed)


def make_en(length: int, seed: int = 0) -> str:
    text = fill_words(_EN_WORDS, length, seed=seed)
    return text[:1].upper() + text[1:]


def make_unbroken(length: int, head: str = "EXTUNBROKEN") -> str:
    """No space, no hyphen, no underscore — a single token of exactly `length` chars."""
    body = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    return (head + body * (length // len(body) + 2))[:length]


def make_sentence(length: int, lang: str, seed: int = 0) -> str:
    """One sentence of exactly `length` chars — commas only inside, one full stop at the end."""
    words = make_ko if lang == "ko" else make_en
    end = "다." if lang == "ko" else "."
    body, index = "", 0
    while len(body) < length:
        body += words(40, seed + index) + ", "
        index += 1
    body = body[: length - len(end)].rstrip(", ")
    return body + "x" * (length - len(end) - len(body)) + end


CODE_100 = ("EXT-CODE-" + "-".join(f"Q{index:02d}X" for index in range(40)))[:CODE_CHARS]
UNBROKEN_300 = make_unbroken(UNBROKEN_CHARS)


def build_file_name(stem: str, *, length: int = MAX_FILE_NAME_CHARS) -> str:
    """A .docx name of exactly `length` chars (default the upload limit 255) — stem padded/cut before the extension."""
    room = length - len(".docx")
    return stem[:room].ljust(room, "x") + ".docx"


def _add_bi(document: DocxDocument, ko: str, en: str, *, style: str | None = None) -> None:
    synthetic_docx.add_paragraphs(document, ko, en, style=style)


def _add_wide_table(document: DocxDocument, seed: int) -> None:
    """14 columns, header + 6 rows — one cell holds the 300-char token, one the 100-char code."""
    header = [f"열 {col + 1} Column {col + 1}" for col in range(TABLE_COLUMNS)]
    rows = [header]
    for row in range(6):
        cells = [f"{make_ko(12, seed + row + col)}\n{make_en(24, seed + row * 3 + col)}" for col in range(TABLE_COLUMNS)]
        if row == 1:
            cells[3] = UNBROKEN_300
        if row == 2:
            cells[7] = CODE_100
        rows.append(cells)
    synthetic_docx.add_table(document, rows)


def build_extreme_content(code: str, seed: int, *, heading_style: str = "Heading 2") -> bytes:
    """Numbered sections 7.1–7.12 (ko then en lines) carrying every extreme text. The mapping seed uses 7.1 · 7.2 · 7.3."""
    document = synthetic_docx.new_docx(code, f"Extreme content {seed}")
    _add_bi(document, f"{code} 극단 자료 문서", f"{code} Extreme data document")
    _add_bi(document, "7 절차", "7 Procedure", style="Heading 1")
    _add_bi(document, "7.1 긴 문장", "7.1 Long sentence", style=heading_style)
    _add_bi(document, make_sentence(LONG_SENTENCE_CHARS, "ko", seed), make_sentence(LONG_SENTENCE_CHARS, "en", seed))
    _add_bi(document, "7.2 끊김 없는 토큰", "7.2 Unbroken token", style=heading_style)
    _add_bi(document, UNBROKEN_300, make_unbroken(UNBROKEN_CHARS, "EXTTOKENEN"))
    _add_bi(document, "7.3 넓은 표", "7.3 Wide table", style=heading_style)
    _add_wide_table(document, seed)
    _add_bi(document, "7.4 긴 코드", "7.4 Long code", style=heading_style)
    _add_bi(document, f"설비 코드 {CODE_100}를 확인한다.", f"Check the equipment code {CODE_100}.")
    _add_bi(document, f"7.5 {make_ko(HEADING_CHARS, seed)}", f"7.5 {make_en(HEADING_CHARS, seed)}", style=heading_style)
    _add_bi(document, "긴 제목 아래의 짧은 글을 확인한다.", "Check the short text under the long heading.")
    for section in range(6, 13):
        _add_bi(document, f"7.{section} 합성 절 {section}", f"7.{section} Synthetic section {section}", style=heading_style)
        for sub in range(1, 4):
            _add_bi(document, f"7.{section}.{sub} {make_ko(60, seed + section * 10 + sub)}", make_en(120, seed + section * 10 + sub))
    return synthetic_docx.save_docx(document)


def build_target_tobe(code: str, sections: int = 25) -> bytes:
    """To-be with many numbered sections 1.1–1.n — one As-is paragraph is mapped to 20 of them."""
    document = synthetic_docx.new_docx(code, "Many targets")
    _add_bi(document, f"{code} 대상 문서", f"{code} Target document")
    _add_bi(document, "1 대상", "1 Targets", style="Heading 1")
    for section in range(1, sections + 1):
        _add_bi(document, f"1.{section} {make_ko(30, section)}", f"1.{section} {make_en(60, section)}", style="Heading 2")
        _add_bi(document, make_ko(120, section * 7), make_en(240, section * 7))
    return synthetic_docx.save_docx(document)


def build_filler(code: str, seed: int, sections: int = 8) -> bytes:
    """Ordinary numbered document — distinct bytes per seed so the upload duplicate check never fires."""
    document = synthetic_docx.new_docx(code, f"Filler {seed}")
    _add_bi(document, f"{code} 채움 문서 {seed}", f"{code} Filler document {seed}")
    _add_bi(document, "5 절차", "5 Procedure", style="Heading 1")
    for section in range(1, sections + 1):
        _add_bi(document, f"5.{section} {make_ko(20, seed + section)}", f"5.{section} {make_en(40, seed + section)}", style="Heading 2")
        _add_bi(document, make_ko(90, seed * 13 + section), make_en(180, seed * 13 + section))
    return synthetic_docx.save_docx(document)


def draw_numbered_icon(index: int) -> bytes:
    """32×32 PNG, no text — a bit pattern of the index makes every icon's bytes (MD5) different."""
    image = Image.new("RGB", (32, 32), "white")
    draw = ImageDraw.Draw(image)
    draw.rectangle((2, 2, 29, 29), outline="black", width=2)
    for bit in range(8):
        if index >> bit & 1:
            x, y = 6 + (bit % 4) * 6, 8 + (bit // 4) * 10
            draw.rectangle((x, y, x + 4, y + 6), fill="black")
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def build_icon_document(code: str) -> bytes:
    """One numbered line per icon — ICON_COUNT distinct pictures under 1 cm, so the bundle icon board lists them all."""
    document = synthetic_docx.new_docx(code, "Many icons")
    _add_bi(document, f"{code} 아이콘 문서", f"{code} Icon document")
    _add_bi(document, "3 아이콘", "3 Icons", style="Heading 1")
    for index in range(ICON_COUNT):
        icon = draw_numbered_icon(index)
        for before, after in ((f"표시 {index + 1} ", " 을 확인한다."), (f"Check the mark {index + 1} ", " before use.")):
            paragraph = document.add_paragraph(before)
            synthetic_docx.add_inline_picture(paragraph, icon, size_cm=0.5)
            paragraph.add_run(after)
    return synthetic_docx.save_docx(document)


def build_long_building_wi(doc_no: str, building: str) -> bytes:
    """Templated synthetic WI whose document-info Building cell is `building` — unmatched values land in axis_raw (100 max)."""
    return synthetic_tobe.build_tobe_wi(building=building, doc_no=doc_no)


def build_main_documents() -> list[DemoDocument]:
    """The ~30 documents of the "EXT UI" bundle (upload order). Rejected / failed rows are seeded separately."""
    asis: list[DemoDocument] = [
        DemoDocument(f"{PREFIX} SOP-QA-7001 Extreme content v1.0.docx", "asis", lambda: build_extreme_content("SOP-QA-7001", 1)),
        DemoDocument(f"{PREFIX} SOP-QA-7002 Icons v1.0.docx", "asis", lambda: build_icon_document("SOP-QA-7002")),
        DemoDocument(
            build_file_name(f"{PREFIX} SOP-QA-7003 " + make_en(400, 3)), "asis", lambda: build_filler("SOP-QA-7003", 3),
        ),
        DemoDocument(
            build_file_name(f"{PREFIX}{make_unbroken(400, 'SOPQA7004LONGUNBROKENFILENAME')}"), "asis",
            lambda: build_filler("SOP-QA-7004", 4),
        ),
        DemoDocument(
            build_file_name(f"{PREFIX} SOP-QA-7005 " + make_ko(400, 5)), "asis", lambda: build_filler("SOP-QA-7005", 5),
        ),
        DemoDocument(f"{PREFIX} SOP-QA-7006 Metadata v1.0.docx", "asis", lambda: build_filler("SOP-QA-7006", 6)),
    ]
    asis += [
        DemoDocument(f"{PREFIX} SOP-QA-71{index:02d} Filler {index} v1.0.docx", "asis",
                     lambda index=index: build_filler(f"SOP-QA-71{index:02d}", 100 + index))
        for index in range(1, 11)
    ]
    tobe: list[DemoDocument] = [
        DemoDocument(f"{PREFIX} tobe_SOP-QA-8001 Extreme content.docx", "tobe", lambda: build_extreme_content("SOP-QA-8001", 2)),
        DemoDocument(f"{PREFIX} tobe_WI-QA-8002 Many targets.docx", "tobe", lambda: build_target_tobe("WI-QA-8002")),
        DemoDocument(
            build_file_name(f"{PREFIX} tobe_WI-QA-8003 " + make_en(400, 8)), "tobe",
            lambda: build_long_building_wi("WI-QA-8003", make_en(160, 31)),
        ),
    ]
    tobe += [
        DemoDocument(f"{PREFIX} tobe_SOP-QA-81{index:02d} Filler {index}.docx", "tobe",
                     lambda index=index: build_filler(f"SOP-QA-81{index:02d}", 200 + index))
        for index in range(1, 9)
    ]
    return [*asis, *tobe]


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("usage: python -m scripts.extreme_docs <directory>", file=sys.stderr)
        sys.exit(2)
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    for demo in build_main_documents():
        (folder / demo.file_name).write_bytes(demo.build())
        print(folder / demo.file_name)
