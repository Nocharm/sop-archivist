// 설명서에 묻기(사용자 결정 2026-12-14) - 상단 바 ? 단추 · Ctrl+/로 여는 떠 있는 창. 머리 막대를 끌어 옮기고 오른쪽 아래 모서리로 크기를 바꾸며, 자리는 이 브라우저에 남는다.
// 질문마다 서버가 맞는 설명서 절을 골라 사내 모델에 묻고(POST /api/manual/ask), 답 밑에 그 절의 링크를 단다. AI가 꺼졌거나 실패하면 링크만.
// 대화는 이 탭의 기억에만 있다 - 서버는 질문 · 답을 남기지 않는다. 창(aria-modal)이 아니라 Esc로 닫히지 않고 뒤 화면의 글쇠도 그대로 듣는다.
"use client";

import { BookOpen, LoaderCircle, MessageCircleQuestion, SendHorizontal, Trash2, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";

import { AiModelChip, formatSelectorLabel } from "@/components/ai-model-chip";
import { ManualQuestionList, ManualSituationRow } from "@/components/manual-chat/manual-situation-row";
import { Tooltip } from "@/components/ui/tooltip";
import { humanizeApiError } from "@/lib/api-errors";
import { askManual, type ManualAskAnswer } from "@/lib/api-manual";
import { ApiError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { MANUAL_PATH } from "@/lib/manual";
import { listAnswerLinks, MANUAL_CHAT_MAX_CHARS, MANUAL_CHAT_WAIT_SECONDS, placeAwayFrom, readChatRect, readSendsScreen, saveChatRect, saveSendsScreen } from "@/lib/manual-chat-model";
import { moveFloatRect, resizeFloatRect, type FloatRect } from "@/lib/preview-model";
import { BUTTON_ICON, BUTTON_SECONDARY } from "@/lib/ui-classes";
import { useAiModelChoice } from "@/lib/use-ai-model-choice";
import { addQuestion, cancelAsking, clearTurns, isWaiting, settleTurn, useManualChatOpening, useManualChatTurns } from "@/lib/use-manual-chat";
import { useManualSituation } from "@/lib/use-manual-situation";
import { usePointerDrag } from "@/lib/use-pointer-drag";
import { useWindowSize } from "@/lib/use-window-size";

interface ManualChatWindowProps {
  /** 지금 화면의 설명서 절 id - 질문과 함께 하나 더 싣는다 */
  screen: string | undefined;
  onClose: () => void;
}

function applyRect(box: HTMLElement | null, rect: FloatRect): void {
  if (box === null) return;
  box.style.left = `${rect.x}px`;
  box.style.top = `${rect.y}px`;
  box.style.width = `${rect.w}px`;
  box.style.height = `${rect.h}px`;
}

export function ManualChatWindow({ screen, onClose }: ManualChatWindowProps) {
  const { t } = useI18n();
  const view = useWindowSize();
  const model = useAiModelChoice("manual_chat");
  const [stored, setStored] = useState<FloatRect | null>(null);
  const turns = useManualChatTurns();
  const isAsking = isWaiting(turns);
  const [text, setText] = useState("");
  // 지금 화면 함께 보내기(사용자 결정 2026-12-16) - 기본 켜짐, 끈 것은 이 브라우저가 기억한다. 상황을 놓지 않은 화면(목록 · 관리)은 null이라 줄이 없다
  const situation = useManualSituation();
  const [sendsScreen, setSendsScreen] = useState(readSendsScreen);
  // 문단 · 알림에서 열었으면(askedId) 그 상황을 묻는 것이라 꺼 둔 사람도 이번은 켜진 채 - 거기서 끄면 그 물음에서는 꺼진다
  const { ask: asked } = useManualChatOpening();
  const [offAskId, setOffAskId] = useState<number | null>(null);
  const askedId = situation?.askedId;
  const isSending = askedId === undefined ? sendsScreen : offAskId !== askedId;
  const sentSituation = isSending ? situation : null;
  const toggleSendsScreen = (isOn: boolean) => {
    saveSendsScreen(isOn);
    setSendsScreen(isOn);
    setOffAskId(isOn ? null : (askedId ?? null));
  };
  const boxRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // 기억한 자리는 그리는 중에 읽는다(서버 그리기에는 창이 없다 - 처음 그리기 뒤 이 창이 열릴 때만 그린다). 창 크기가 바뀌면 그 안으로
  // 문단에서 열었으면 그 문단을 덮지 않는 자리로 비킨다 - 비킨 자리는 기억하지 않고, 사람이 옮기면(keep) 그 자리가 이긴다
  const [movedAskId, setMovedAskId] = useState<number | null>(null);
  const keptRect = readChatRect(view, stored);
  const rect = asked?.avoid === undefined || movedAskId === asked.id ? keptRect : placeAwayFrom(keptRect, asked.avoid, view);
  const isOnControl = (target: EventTarget) => target instanceof Element && target.closest("button, select, [role='combobox'], .ai-chip") !== null;

  const keep = (next: FloatRect) => {
    saveChatRect(next);
    setStored(next);
    setMovedAskId(asked?.id ?? null);
  };
  const move = usePointerDrag({
    isGuarded: isOnControl,
    onMove: (dx, dy) => applyRect(boxRef.current, moveFloatRect(rect, dx, dy, view)),
    onEnd(dx, dy, moved) {
      if (moved) keep(moveFloatRect(rect, dx, dy, view));
      else applyRect(boxRef.current, rect);
    },
  });
  const resize = usePointerDrag({
    onMove: (dx, dy) => applyRect(boxRef.current, resizeFloatRect(rect, dx, dy, view)),
    onEnd(dx, dy, moved) {
      if (moved) keep(resizeFloatRect(rect, dx, dy, view));
      else applyRect(boxRef.current, rect);
    },
  });

  // 새 질문 · 답이 그려지면 맨 아래로 - 마지막 줄의 ref가 붙을 때
  const scrollToEnd = (node: HTMLElement | null) => {
    const list = listRef.current;
    if (node !== null && list !== null) list.scrollTop = list.scrollHeight;
  };

  const ask = async (typed: string) => {
    const question = typed.trim();
    if (question === "" || isAsking) return;
    const { id, signal } = addQuestion(question, sentSituation?.summary ?? null);
    setText("");
    try {
      const sent = sentSituation === null ? undefined : { lines: sentSituation.lines, codes: sentSituation.codes };
      const answer = await askManual({ question, screen, situation: sent, model: model.requestModel }, signal);
      if (answer.model !== null) model.checkAnswer([answer.model]);
      settleTurn(id, { answer });
    } catch (err) {
      if (signal.aborted) {
        settleTurn(id, { isCancelled: true });
        inputRef.current?.focus();
        return;
      }
      if (err instanceof ApiError && err.rule?.code === "ai_model_unavailable") model.forget(); // 고른 모델이 그사이 꺼졌다 - 지정 모델로 돌아간다
      settleTurn(id, { error: humanizeApiError(err, t) });
    }
    inputRef.current?.focus(); // 창을 그사이 닫았으면 없다
  };

  // 기다리는 동안 창 안의 Esc는 묻기를 끊는다 - 창은 aria-modal이 아니지만 창 안에서 누른 글쇠는 뒤 화면이 받지 않는다(assign-keys isKeyTaken)
  const handleWindowKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || !isAsking || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    cancelAsking();
  };

  const handleInputKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 한글 조합 중의 Enter는 글자를 맺는 것이다
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void ask(text);
    }
  };

  // 지난 대화가 있어도 문단 · 알림에서 새로 열었으면 그 밑에 질문 제안 - 하나 물으면 걷고, 앞 답을 기다리는 동안은 누를 수 없으니 두지 않는다
  const isFreshAsk = askedId !== undefined && asked !== null && (turns.at(-1)?.id ?? 0) <= asked.afterTurn;
  const questionList = (turns.length === 0 || isFreshAsk) && !isAsking && sentSituation !== null && <ManualQuestionList questions={sentSituation.questions} onAsk={(question) => void ask(question)} />;

  return (
    <section ref={boxRef} className="mchat" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} aria-label={t("manualChat.title")} data-testid="manual-chat" onKeyDown={handleWindowKey}>
      <header className="mchat-bar" data-testid="manual-chat-bar" {...move}>
        <MessageCircleQuestion size={15} strokeWidth={1.5} className="flex-none text-ink-3" aria-hidden />
        <b className="flex-none">{t("manualChat.title")}</b>
        <span className="flex-1" />
        <AiModelChip choice={model} testId="manual-chat-model" />
        <Tooltip align="end" label={t("manualChat.clear")}>
          <button type="button" className={BUTTON_ICON} aria-label={t("manualChat.clear")} data-testid="manual-chat-clear" disabled={turns.length === 0} onClick={clearTurns}>
            <Trash2 size={15} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip align="end" label={t("common.close")}>
          <button type="button" className={BUTTON_ICON} aria-label={t("common.close")} data-testid="manual-chat-close" onClick={onClose}>
            <X size={15} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
      </header>
      <div ref={listRef} className="mchat-list" data-testid="manual-chat-list" aria-live="polite">
        {turns.length === 0 && (
          <p className="mchat-hint" data-testid="manual-chat-hint">
            {t("manualChat.hint")}
          </p>
        )}
        {turns.length === 0 && questionList}
        {turns.map((turn) => (
          <div key={turn.id} ref={scrollToEnd} className="mchat-turn" data-testid="manual-chat-turn">
            <p className="mchat-q">{turn.question}</p>
            {turn.sentWith !== null && (
              <span className="mchat-with" data-testid="manual-chat-sent-with">
                {t("manualChat.sit.sentWith", { summary: turn.sentWith })}
              </span>
            )}
            {turn.answer === null && turn.error === null && !turn.isCancelled && (
              <div ref={scrollToEnd} className="mchat-waiting">
                <p className="mchat-wait" data-testid="manual-chat-waiting">
                  <LoaderCircle size={14} strokeWidth={1.5} className="animate-spin" aria-hidden />
                  {t("manualChat.thinking")}
                  <button type="button" className={`${BUTTON_SECONDARY} mchat-cancel`} data-testid="manual-chat-cancel" onClick={cancelAsking}>
                    {t("manualChat.cancel")}
                  </button>
                </p>
                <p className="mchat-note">{t("manualChat.waitLimit", { n: MANUAL_CHAT_WAIT_SECONDS })}</p>
              </div>
            )}
            {turn.isCancelled && (
              <p ref={scrollToEnd} className="mchat-note" data-testid="manual-chat-cancelled">
                {t("manualChat.cancelled")}
              </p>
            )}
            {turn.error !== null && (
              <p ref={scrollToEnd} className="mchat-note" data-tone="error" data-testid="manual-chat-error">
                {turn.error}
              </p>
            )}
            {turn.answer !== null && (
              <AnswerBlock
                answer={turn.answer}
                modelLabel={turn.answer.model === null ? null : formatSelectorLabel(model.models, turn.answer.model)}
                switchedLabel={turn.answer.switched_from === null ? null : formatSelectorLabel(model.models, turn.answer.switched_from)}
                onShown={scrollToEnd}
              />
            )}
          </div>
        ))}
        {turns.length > 0 && questionList && (
          <div key={askedId} ref={scrollToEnd} className="mchat-more-sugs">
            {questionList}
          </div>
        )}
      </div>
      {situation !== null && <ManualSituationRow situation={situation} isOn={isSending} onToggle={toggleSendsScreen} />}
      <div className="mchat-input">
        {/* 열면 바로 친다 - 창은 닫으면 사라지고 열 때마다 새로 그려진다. 열린 채 문단 · 알림에서 다시 열면 key가 바뀌어 다시 포커스를 받는다(쓰던 글은 text에 남는다) */}
        <textarea
          key={asked?.id ?? 0}
          ref={inputRef}
          autoFocus
          rows={2}
          value={text}
          maxLength={MANUAL_CHAT_MAX_CHARS}
          placeholder={t("manualChat.placeholder")}
          aria-label={t("manualChat.placeholder")}
          data-testid="manual-chat-input"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleInputKey}
        />
        <Tooltip align="end" label={t("manualChat.ask")}>
          <button type="button" className={BUTTON_ICON} aria-label={t("manualChat.ask")} data-testid="manual-chat-ask" disabled={text.trim() === "" || isAsking} onClick={() => void ask(text)}>
            <SendHorizontal size={16} strokeWidth={1.5} aria-hidden />
          </button>
        </Tooltip>
      </div>
      <p className="mchat-foot">{t("manualChat.notSaved")}</p>
      {/* 모서리 크기 바꾸기는 마우스 손짓이다 - 글쇠로는 기본 크기 그대로 쓴다 */}
      <div className="mchat-grip" aria-hidden data-testid="manual-chat-resize" {...resize} />
    </section>
  );
}

function AnswerBlock({ answer, modelLabel, switchedLabel, onShown }: { answer: ManualAskAnswer; modelLabel: string | null; switchedLabel: string | null; onShown: (node: HTMLElement | null) => void }) {
  const { t } = useI18n();
  const { kind, links } = listAnswerLinks(answer);
  const lead =
    answer.ai === "off" ? t("manualChat.aiOff") : answer.ai === "failed" ? t(answer.failure === "no_model" ? "manualChat.noModel" : "manualChat.failed") : answer.ai === "no_match" ? t("manualChat.noMatch") : null;
  return (
    <div ref={onShown} className="mchat-a" data-testid="manual-chat-answer" data-ai={answer.ai}>
      {answer.answer !== null && <p className="mchat-text">{answer.answer}</p>}
      {lead !== null && (
        <p className="mchat-note" data-tone={answer.ai === "failed" ? "warn" : "info"}>
          {lead}
        </p>
      )}
      {links.length > 0 && (
        <div className="mchat-links">
          <span className="mchat-links-label">{t(kind === "sources" ? "manualChat.sources" : "manualChat.related")}</span>
          {links.map((link) => (
            <a key={link.id} href={`${MANUAL_PATH}#${link.id}`} target="_blank" rel="noreferrer" className="mchat-link" data-testid={`manual-chat-link-${link.id}`}>
              <BookOpen size={13} strokeWidth={1.5} aria-hidden />
              {link.title}
            </a>
          ))}
        </div>
      )}
      {answer.ai === "no_match" && (
        <a href={MANUAL_PATH} target="_blank" rel="noreferrer" className="mchat-link" data-testid="manual-chat-open-manual">
          <BookOpen size={13} strokeWidth={1.5} aria-hidden />
          {t("manualChat.openManual")}
        </a>
      )}
      {answer.ai === "ok" && modelLabel !== null && (
        <p className="mchat-model" data-testid="manual-chat-answered-by">
          {t("manualChat.answeredBy", { model: modelLabel })}
          {switchedLabel !== null && ` ${t("manualChat.insteadOf", { model: switchedLabel })}`}
        </p>
      )}
    </div>
  );
}
