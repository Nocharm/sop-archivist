-- 실사례 문단 고친 수 — 문서마다 문단 조작 종류(op)별 structure_edits 건수 (db-viewer 조회문, 한 문단 모델 설계 §5.3)
-- 쓰임: :4444(또는 운영)에 실사례를 올려 사람이 문단을 고친 뒤, 이 숫자가 다음 문단 자르기 규칙(paragraphs.ParagraphRules 기본값) 조정의 근거다.
--       "정답이 되려면 사람이 해야 한 조작 수"를 문서마다 본다 — 많이 고친 문서 · 조작 종류가 규칙이 놓친 꼴이다.
-- 읽기만 하고 payload는 고르지 않는다(원문 글은 없고 줄 · 문단 id와 앞 값뿐이다).
-- 세는 것은 지금 서 있는 조작이다: 되돌린 조작(Undo)은 행이 지워지고, Re-read · Move to As-is · 문서 지우기는 그 문서의 행을 함께 지운다.
-- 표 칸은 backend/alembic/versions/0016_unified_paragraphs.py: structure_edits(id, document_id, actor, created_at, op, payload),
--   op ∈ new_paragraph · attach_up · send_down · hide · show · split_line · join_next · read_table.
-- db-viewer(SQL 창)에 붙이거나 서버에서 docs/deploy/db-viewer-readonly.md §6처럼 dbviewer_ro로 돌린다(postgres).

-- 1) 문서마다 조작 종류별 수 (많이 고친 문서부터)
select b.code as bundle,
       d.side,
       d.kind,
       coalesce(nullif(d.doc_no, ''), d.file_name) as document,
       count(*) as total,
       count(*) filter (where e.op = 'new_paragraph') as new_paragraph,
       count(*) filter (where e.op = 'attach_up') as attach_up,
       count(*) filter (where e.op = 'send_down') as send_down,
       count(*) filter (where e.op = 'hide') as hide,
       count(*) filter (where e.op = 'show') as show,
       count(*) filter (where e.op = 'split_line') as split_line,
       count(*) filter (where e.op = 'join_next') as join_next,
       count(*) filter (where e.op = 'read_table') as read_table,
       (select count(*) from doc_paragraphs p where p.document_id = d.id) as paragraphs_now,
       min(e.created_at) as first_edit,
       max(e.created_at) as last_edit
from structure_edits e
join documents d on d.id = e.document_id
join bundles b on b.id = d.bundle_id
group by b.code, d.id, d.side, d.kind, d.doc_no, d.file_name
order by total desc, bundle, document;

-- 2) 쪽(As-is · To-be) · 문서 종류(SOP · WI)마다 조작 종류별 합계
select d.side, d.kind, e.op, count(*) as edits, count(distinct e.document_id) as documents
from structure_edits e
join documents d on d.id = e.document_id
group by d.side, d.kind, e.op
order by d.side, d.kind, edits desc;

-- 3) 한 번도 고치지 않은 읽은 문서 수 (쪽 · 종류마다) — 1)의 분모
select d.side, d.kind, count(*) as ready_documents,
       count(*) filter (where not exists (select 1 from structure_edits e where e.document_id = d.id)) as untouched
from documents d
where d.status = 'ready'
group by d.side, d.kind
order by d.side, d.kind;
