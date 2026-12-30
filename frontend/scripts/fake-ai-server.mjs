// 로컬 개발·스모크용 가짜 AI — OpenAI 호환 /v1/chat/completions, /v1/embeddings, /v1/models를 흉내 낸다. 합성 응답이고 실제 모델이 아니다.
// 실행(저장소 루트에서, Node 24 / 의존성 없음):
//   bash:        node frontend/scripts/fake-ai-server.mjs
//   PowerShell:  node frontend\scripts\fake-ai-server.mjs
//   포트 변경:    PORT=9998 node frontend/scripts/fake-ai-server.mjs   (PowerShell: $env:PORT="9998"; node ...)
// backend는 AI_ENABLED=true AI_BASE_URL=http://localhost:9999/v1 AI_MODEL=fake AI_API_TOKEN=fake AI_ENDPOINTS=""
//   임베딩까지 쓰면 EMBED_ENABLED=true EMBED_BASE_URL=http://localhost:9999/v1 EMBED_API_TOKEN=fake EMBED_MODEL=fake
//   (토큰이 비어도 ai_client는 "Bearer " 헤더를 보내 빈 토큰이면 요청 단계에서 실패하니 아무 값이나 넣는다)
// SOP 작업은 사용자 메시지의 data 구간 task로 답한다 — classify=첫 칸 후보+원문 그대로, translate=`[도착 언어] 원문`, match=as_is, split=조각 하나(나누지 않음), unwrap_order=받은 줄 차례를 거꾸로, table_follow=받은 줄 차례 그대로 + 첫 줄 번호 한 칸, grant=줄마다 ID·코드·한글 낱말과 줄에 든 역할 이름, pick_translate=고정 영문 글, manual_chat=(실었으면 상황의 문단 줄 +) 첫 절의 첫 문장.
// FAKE_AI_SPLIT=1이면 classify와 split이 원문을 가운데 빈칸에서 두 문장으로 나눠 답한다 — 화면의 "AI 나눔 제안 확정"·쪼개기 화면의 나누기 제안 경로를 스모크로 밟기 위한 것(기본은 끈다).
// section_rank(AI 보조 순위, N12)는 묶음마다 받은 후보 id 차례를 거꾸로 셋까지 답한다(첫 후보가 바뀌어 AI 꼬리표가 보인다).
//   FAKE_AI_RANK=unknown이면 후보에 없는 id만 답한다(서버가 버려 글자 겹침 후보가 그대로 — N12-AC2),
//   FAKE_AI_RANK=deleted면 순위 없이 deleted_likely만 참으로 답한다(Deleted? 칩).
//   후보에 줄(lines — backend AI_SECTION_RANK_LINES_ENABLED)이 있으면 고른 후보마다 마지막 줄을 line_picks로 답한다(근거 줄이 바뀌는 배선 확인용).
//   backend는 AI 설정에 더해 AI_SECTION_RANK_ENABLED=true여야 작업을 쌓는다.
// /v1/models는 fake · fake-b 둘을 낸다. FAKE_AI_FAIL_MODEL=fake-b면 그 모델로 온 채팅에 503 — 다시 하기 창(다른 모델로) 배선 확인용(스모크에도 같은 값을 준다).
//   FAKE_AI_RANK_DELAY_MS(기본 1500)만큼 section_rank 답을 늦춘다 — 배정 화면이 AI 순위를 기다리는 동안의 점 넷 · 글쇠 쉼(P4)이 스모크에서 보이게. 0이면 바로 답한다.
// change_summary(두 칸 AI 제안)는 쓰는 법 셋 · 두 언어로 답하고 FAKE_AI_SUMMARY_DELAY_MS(기본 1200)만큼 늦춘다 - 기다리는 점이 스모크에서 보이게.
// GET /_requests는 받은 section_rank 요청의 data 구간을 최근 20개까지 돌려준다 — 다른 묶음의 확정이 예시로 들어갔는지 보는 용(N12-AC3, 로컬 전용).
// data 구간이 없는 호출에는 {"ok": true}를 답한다 — 관리 화면의 연결 점검(ping) 배선 확인용. 사용량 집계용 usage는 늘 싣는다.
import { createHash } from "node:crypto";
import http from "node:http";

const PORT = Number(process.env.PORT ?? 9999);
const MODEL_ID = "fake";
const MODEL_IDS = [MODEL_ID, "fake-b"]; // /v1/models가 내는 모델 - 관리 화면 모델 표 · 사람의 모델 칩 · 다시 하기 창이 둘을 고르게
const FAIL_MODEL = process.env.FAKE_AI_FAIL_MODEL ?? ""; // 이 모델로 온 채팅에 503 - 다시 하기 창(server_error → 다른 모델로) 배선 확인용
const REPLY_CONTENT = '{"ok": true}';
const FAKE_REASON = "합성: 가짜 AI 서버의 고정 응답이다.";
const FAKE_RULE_IDS = ["R01"]; // 규칙 문서에 있는 ID — 없는 ID는 backend가 경고로 남긴다
const TEXT_UNIT_KINDS = ["sentence", "heading", "cell_sentence"]; // 고쳐 쓴 문장이 필요한 단위 — 표·그림은 자리만 고른다
const SPLIT_REWRITES = process.env.FAKE_AI_SPLIT === "1";
const RANK_MODE = process.env.FAKE_AI_RANK ?? "reverse"; // reverse · unknown · deleted
const RANK_DELAY_MS = Number(process.env.FAKE_AI_RANK_DELAY_MS ?? 1500); // section_rank 답을 늦추는 시간(ms) — backend AI 타임아웃(60초)보다 훨씬 짧게, 늘리면 스모크 assign:ai가 그만큼 오래 걸린다
const DELAY_MS = { section_rank: RANK_DELAY_MS, change_summary: Number(process.env.FAKE_AI_SUMMARY_DELAY_MS ?? 1200), manual_chat: 800 }; // 작업마다 답을 늦추는 시간(ms) - 0이면 바로 답한다
const UNKNOWN_NODE_ID = 987654321; // 어느 묶음의 후보에도 없을 마디 id
const KEPT_REQUESTS = 20; // GET /_requests가 돌려주는 최근 요청 수
const rankRequests = [];

/** 가운데에 가까운 빈칸에서 둘로 - 빈칸이 없으면 나누지 않는다 */
function splitInTwo(text) {
  const spaces = [...text.matchAll(/ /g)].map((match) => match.index);
  if (spaces.length === 0) return [text];
  const cut = spaces.reduce((best, at) => (Math.abs(at - text.length / 2) < Math.abs(best - text.length / 2) ? at : best));
  return [text.slice(0, cut).trim(), text.slice(cut + 1).trim()].filter(Boolean);
}
// backend app/sop/ai/llm.py wrap_data의 구분 줄 — 여는 줄과 닫는 줄의 nonce가 같아야 한 구간이다
const DATA_BLOCK_RE = /^<<<DATA ([0-9a-f]+)>>>\n(.*)\n<<<END DATA \1>>>$/m;

const TASK_REPLIES = {
  classify(data) {
    const rewrites = {};
    for (const unit of data.units) {
      if (TEXT_UNIT_KINDS.includes(unit.kind)) {
        rewrites[unit.lang] = [...(rewrites[unit.lang] ?? []), ...(SPLIT_REWRITES ? splitInTwo(unit.text) : [unit.text])];
      }
    }
    return {
      candidate: data.candidates[0].key,
      reason: FAKE_REASON,
      rule_ids: FAKE_RULE_IDS,
      evidence: data.units.filter((unit) => unit.text).map((unit) => ({ unit_id: unit.id, quote: unit.text })),
      change_type: "as_is",
      rewrites,
    };
  },
  translate: (data) => ({ text: `[${data.to}] ${data.text}` }),
  match: () => ({ change_type: "as_is", reason: FAKE_REASON, rule_ids: FAKE_RULE_IDS }),
  split: (data) => ({ parts: SPLIT_REWRITES ? splitInTwo(data.text) : [data.text], reason: FAKE_REASON, rule_ids: FAKE_RULE_IDS }),
  // AI 보조 순위 - 받은 요청을 남기고(GET /_requests) 묶음마다 후보 차례를 거꾸로 셋까지(모드는 위 머리말)
  section_rank(data) {
    rankRequests.push(data);
    if (rankRequests.length > KEPT_REQUESTS) rankRequests.shift();
    return {
      items: (data.paragraphs ?? []).map((paragraph) => {
        const ids = (paragraph.candidates ?? []).map((candidate) => candidate.id);
        if (RANK_MODE === "unknown") return { paragraph_id: paragraph.id, ranking: [UNKNOWN_NODE_ID, UNKNOWN_NODE_ID + 1], deleted_likely: false };
        if (RANK_MODE === "deleted") return { paragraph_id: paragraph.id, ranking: [], deleted_likely: true };
        const ranking = ids.reverse().slice(0, 3);
        // 줄까지 고르기(AI_SECTION_RANK_LINES_ENABLED) - 줄을 실은 후보 가운데 고른 것마다 마지막 줄 하나(서버 근거 줄과 달라 보이게)
        const linePicks = (paragraph.candidates ?? [])
          .filter((candidate) => ranking.includes(candidate.id) && (candidate.lines ?? []).length > 0)
          .map((candidate) => ({ id: candidate.id, lines: [candidate.lines.length] }));
        return { paragraph_id: paragraph.id, ranking, deleted_likely: false, ...(linePicks.length > 0 ? { line_picks: linePicks } : {}) };
      }),
    };
  },
  // Change summary · 사유 - 쓰는 법 셋을 두 언어로. 첫 글에는 두 문서에 없는 숫자(777)를 끼워 숫자 경고를 보이고, 사유는 첫 후보를 고르되 없으면 짧게 쓴다
  change_summary(data) {
    const isAdded = !data.asis; // 실은 To-be(새로 더함) - 견줄 As-is가 없다
    const start = String(data.asis || data.tobe || "").split(/\s+/).slice(0, 4).join(" ");
    const justify = (lang, written) => ((data.justifications?.[lang] ?? []).length > 0 ? { pick: data.justifications[lang][0].number } : { write: written });
    // 이미 쓴 글을 받았으면 받은 칸을 짧은 글 끝에 적는다 - 실려 갔는지 화면에서 보이게
    const seen = Object.keys(data.entered ?? {}).length > 0 ? ` (read: ${Object.keys(data.entered).join(", ")})` : "";
    if (isAdded) {
      return {
        kinds: ["added"],
        brief: { en: `'${start}' is added in 777 words.${seen}`, ko: `'${start}' 내용을 777자로 더함.` },
        itemized: { en: `1) '${start}' is added.\n2) A check is added.`, ko: `1) '${start}' 내용을 더함.\n2) 점검을 더함.` },
        standard: { en: `'${start}' is added.`, ko: `'${start}'가 더해짐.` },
        justification: { en: justify("en", "A new requirement is added."), ko: justify("ko", "새 요구 사항을 더함.") },
      };
    }
    return {
      kinds: ["reworded"],
      brief: { en: `'${start}' is reworded in 777 words.${seen}`, ko: `'${start}' 문장을 777자로 고침.` },
      itemized: { en: `1) '${start}' is reworded.\n2) A step is added.`, ko: `1) '${start}' 문장을 고침.\n2) 단계가 더해짐.` },
      standard: { en: "The sentence has been updated without changing its meaning.", ko: "뜻은 같고 문장만 고침." },
      justification: { en: justify("en", "Wording is aligned with the new WI."), ko: justify("ko", "새 WI의 표현에 맞춤.") },
    };
  },
  // 벗긴 표 줄 순서 - 받은 차례를 거꾸로 답한다(옮길 줄이 생겨 미리 보기 경로를 밟는다)
  unwrap_order: (data) => ({ order: (data.lines ?? []).map((line) => line.id).reverse(), reason: FAKE_REASON }),
  // 한글 표처럼 하기 - 받은 영어 줄 차례를 그대로 두고 첫 줄 번호만 한 칸 고치게 답한다(칩 하나가 서는 경로를 밟는다)
  table_follow: (data) => ({
    actions: (data.lines ?? []).map((line, index) => ({ id: line.id, order: index + 1, ...(index === 0 ? { number: "9.9" } : {}) })),
    reason: FAKE_REASON,
  }),
  // 새 문서 목록 읽기 - 글의 줄마다 첫 문서 번호를 한 줄로 답한다(SOP-…는 SOP, WI-…는 바로 앞 SOP 아래의 WI, 나머지는 종류 없이).
  // 번호 뒤의 글(칸 구분 " | " 다음 칸)을 제목으로 쓴다. 글에 없는 번호 하나를 끼워 서버가 버리는지도 보인다
  tobe_list(data) {
    const docs = [];
    let lastSop = null;
    for (const line of String(data.text ?? "").split("\n")) {
      const code = /(?<![A-Za-z0-9])([A-Z]{2,}(?:-[A-Z0-9]{1,8})*-\d{1,6})(?![A-Za-z0-9])/.exec(line)?.[1];
      if (!code || docs.some((doc) => doc.code === code)) continue;
      const title = (line.split(" | ")[1] ?? "").trim();
      const docType = code.startsWith("SOP") ? "sop" : code.startsWith("WI") ? "wi" : null;
      if (docType === "sop") lastSop = code;
      docs.push({ code, title, doc_type: docType, parent_code: docType === "wi" ? lastSop : null, is_equipment_sop: false, steps: docType === "wi" ? ["Prepare", "Run"] : [] });
    }
    return { docs: [...docs, { code: "SOP-INVENTED-999", title: "not in the text", doc_type: "sop", parent_code: null, is_equipment_sop: false, steps: [] }] };
  },
  // 한글로 쓴 글을 영문으로(두 칸 창) - 뜻을 읽지 않는 고정 글
  pick_translate() {
    return { text: "SYNTHETIC: rewritten in English." };
  },
  // 설명서에 묻기 - 받은 첫 절의 첫 본문 문장으로 답하고 그 절에 기댔다고 한다(배선 확인용 - 뜻을 읽지 않는다). FAKE_AI_SUMMARY_DELAY_MS처럼 늦춰 기다림이 보이게
  manual_chat(data) {
    const first = (data.sections ?? [])[0];
    if (!first) return { answer: "The manual sections found do not cover this.", used: [] };
    const body = String(first.text ?? "").split("\n").slice(1).join(" ").replace(/[*`>#\[\]!]/g, "").trim();
    const sentence = body.split(/(?<=[.다])\s/)[0] ?? "";
    // 지금 화면의 상황을 실었으면 그 문단 줄(없으면 첫 줄)을 앞에 되돌린다 - 상황이 모델까지 갔는지 스모크가 보게
    const situation = data.situation ?? [];
    const seen = situation.find((line) => /^(문단|Paragraph): /.test(line)) ?? situation[0];
    return { answer: `(fake AI) ${seen === undefined ? "" : `[${seen}] `}${sentence.slice(0, 200)}`, used: [first.id] };
  },
  // 부여 지시 읽기 - 줄마다 로그인 ID·부서 코드·2~4자 한글 낱말(역할·동작 말 제외)을 대상으로, 줄에 든 역할 이름·권한 키를 그대로 답한다.
  // 회수 말이 있으면 remove. 이름 맞추기·목록에 없음·동명이인 고르기는 backend와 화면이 하므로 여기서는 글자만 옮긴다
  grant(data) {
    const roles = (data.roles ?? []).map(String);
    const permissions = (data.permissions ?? []).map(String);
    const actionWords = /^(회수|빼기|삭제|제거|추가|부여|주기|부서|부서에|에게|역할|권한)$/;
    const lines = [];
    String(data.text ?? "").split("\n").forEach((raw, index) => {
      const text = raw.trim();
      if (!text) return;
      const lower = text.toLowerCase();
      const foundRoles = roles.filter((role) => lower.includes(role.toLowerCase()));
      const foundPermissions = permissions.filter((key) => text.includes(key));
      const roleWords = new Set(foundRoles.flatMap((role) => role.split(/\s+/)));
      const ids = text.match(/\b[a-z][a-z0-9]*(?:\.[a-z0-9]+)+\b/g) ?? [];
      const codes = text.match(/\b[A-Z]{2,5}-[A-Z0-9]{1,5}\b/g) ?? [];
      const names = (text.match(/[가-힣]{2,4}/g) ?? []).filter((word) => !actionWords.test(word) && !roleWords.has(word));
      const subjects = [...new Set([...ids.filter((id) => !foundPermissions.includes(id)), ...codes, ...names])];
      lines.push({ line: index + 1, action: /회수|빼|삭제|제거|remove|revoke/i.test(text) ? "remove" : "add", subjects, roles: foundRoles, permissions: foundPermissions });
    });
    return { lines };
  },
};

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function readJsonBody(req, res, handleBody) {
  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
  });
  req.on("end", () => {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      sendJson(res, 400, { error: { message: "request body is not valid JSON" } });
      return;
    }
    handleBody(body);
  });
}

function readDataBlock(messages) {
  const user = (messages ?? []).find((message) => message.role === "user");
  const match = typeof user?.content === "string" ? DATA_BLOCK_RE.exec(user.content) : null;
  return match ? JSON.parse(match[2]) : null;
}

function buildReplyContent(data) {
  const buildReply = TASK_REPLIES[data?.task];
  return buildReply ? JSON.stringify(buildReply(data)) : REPLY_CONTENT;
}

function handleChatCompletions(req, res) {
  readJsonBody(req, res, (request) => {
    const data = readDataBlock(request.messages);
    if (FAIL_MODEL !== "" && request.model === FAIL_MODEL) {
      sendJson(res, 503, { error: { message: `fake ai: ${FAIL_MODEL} is set to fail (FAKE_AI_FAIL_MODEL)` } });
      return;
    }
    const reply = () =>
      sendJson(res, 200, {
        id: "chatcmpl-fake",
        object: "chat.completion",
        model: request.model || MODEL_ID,
        choices: [{ index: 0, message: { role: "assistant", content: buildReplyContent(data) }, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      });
    const delay = DELAY_MS[data?.task] ?? 0;
    if (delay > 0) setTimeout(reply, delay);
    else reply();
  });
}

// 같은 뜻으로 칠 낱말 — 첫 낱말로 모은다. 뜻으로 찾기의 배선만 본다(진짜 모델이 아니다)
const SAME_MEANING = [["clean", "wash", "wipe"], ["check", "verify", "confirm"], ["record", "write", "log"], ["balance", "scale"]];
const EMBED_DIM = 256;

// 낱말마다 해시로 정한 방향을 더한 고정 벡터 — 같은 글은 늘 같은 벡터, 같은 뜻 낱말을 나눠 쓰는 글끼리 가깝다
function buildEmbedding(text) {
  const vector = new Array(EMBED_DIM).fill(0.01); // 낱말이 없는 글도 영벡터가 아니게
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const same = SAME_MEANING.find((words) => words.includes(word));
    const digest = createHash("sha256").update(same ? same[0] : word).digest();
    for (let at = 0; at < 16; at += 2) vector[digest[at]] += digest[at + 1] < 128 ? -1 : 1;
  }
  return vector;
}

function handleEmbeddings(req, res) {
  readJsonBody(req, res, (request) => {
    sendJson(res, 200, {
      object: "list",
      model: request.model || MODEL_ID,
      data: request.input.map((text, index) => ({ object: "embedding", index, embedding: buildEmbedding(text) })),
      usage: { prompt_tokens: 5, total_tokens: 5 },
    });
  });
}

const server = http.createServer((req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  if (req.method === "POST" && path === "/v1/chat/completions") {
    handleChatCompletions(req, res);
  } else if (req.method === "POST" && path === "/v1/embeddings") {
    handleEmbeddings(req, res);
  } else if (req.method === "GET" && path === "/_requests") {
    sendJson(res, 200, { section_rank: rankRequests });
  } else if (req.method === "GET" && path === "/v1/models") {
    sendJson(res, 200, { object: "list", data: MODEL_IDS.map((id) => ({ id, object: "model" })) });
  } else {
    sendJson(res, 404, { error: { message: `no route for ${req.method} ${path}` } });
  }
});

// 로컬 전용 — 외부에서 닿을 필요가 없으니 루프백에만 연다
server.listen(PORT, "127.0.0.1", () => console.log(`fake ai on http://127.0.0.1:${PORT}/v1`));
