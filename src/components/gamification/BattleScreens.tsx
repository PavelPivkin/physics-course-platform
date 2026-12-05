import type { ReactNode } from "react";
import { graphNodeById } from "../../data/intensiveGraph.ts";
import { QUESTIONS_PER_ROUND, ROUND_NUMBERS, ROUND_TESTS } from "../../lib/battle/rules.ts";
import type { BattleReason, BattleReward, BattleRoundView, BattleState, BattleSummary, TopicChoice } from "../../types/battle.ts";
import { RankBadge } from "./RankBadge.tsx";
import { RewardScreen } from "./RewardScreen.tsx";
import { SocialAvatar } from "./socialShared.tsx";

export const REASON_TEXT: Record<BattleReason, string> = {
  score: "по итогам шести раундов",
  early: "досрочно: соперник уже не мог догнать",
  extra: "в дополнительном раунде",
  draw: "дополнительный раунд тоже закончился вничью",
  forfeit: "по сроку хода",
};

export function hoursLeft(iso: string | null, now = Date.now()): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return "срок вышел";
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return hours > 0 ? `${hours} ч ${minutes} мин` : `${Math.max(1, minutes)} мин`;
}

export function roundLabel(round: BattleRoundView): string {
  return round.kind === "extra" ? "Дополнительный раунд" : `Раунд ${round.no}`;
}

/** Табло матча: аватары, ранги и счёт по раундам. */
export function Scoreboard({ battle, myAvatar, myName }: { battle: BattleSummary; myAvatar: BattleSummary["opponent"]["avatar"]; myName: string }) {
  return (
    <div className="battle-score" aria-label={`Счёт по раундам: ${battle.score.me} : ${battle.score.them}`}>
      <div className="battle-side">
        <SocialAvatar avatar={myAvatar} name={myName} size={56} />
        <span>Вы</span>
      </div>
      <b className="battle-score-num">{battle.score.me}<i>:</i>{battle.score.them}</b>
      <div className="battle-side">
        <SocialAvatar avatar={battle.opponent.avatar} name={battle.opponent.name} size={56} />
        <span>{battle.opponent.name}</span>
        <RankBadge rank={battle.opponent.rank} compact />
      </div>
    </div>
  );
}

/** Точки результата раундов: ✓ — мой раунд лучше, ✗ — хуже, = — поровну. Скрытые раунды — пустые. */
export function RoundStrip({ rounds }: { rounds: BattleRoundView[] }) {
  return (
    <ol className="battle-strip" aria-label="Раунды матча">
      {rounds.map((round) => {
        const known = round.myCorrect !== null && round.theirCorrect !== null;
        const tone = !known ? "" : round.myCorrect! > round.theirCorrect! ? "is-win" : round.myCorrect! < round.theirCorrect! ? "is-loss" : "is-draw";
        return (
          <li key={round.no} className={tone} title={round.topicTitle ?? "Тема не выбрана"}>
            <span>{round.kind === "extra" ? "+" : round.no}</span>
            {known && <small>{round.myCorrect}:{round.theirCorrect}</small>}
          </li>
        );
      })}
    </ol>
  );
}

export function TopicPicker({ battle, choices, busyNode, onPick }: { battle: BattleState; choices: TopicChoice[]; busyNode: string | null; onPick: (node: string) => void }) {
  const round = battle.rounds.find((item) => item.no === battle.currentRound);
  return (
    <section className="battle-stage battle-pick" aria-label="Выбор темы">
      <header className="battle-stage-head">
        <p className="eyebrow">{round ? roundLabel(round) : "Раунд"} · ваш выбор</p>
        <h1>Выберите тему раунда</h1>
        <p className="battle-lead">В раунде {ROUND_TESTS} теста и {ROUND_NUMBERS} задача с числом. Соперник сыграет те же вопросы.</p>
      </header>
      <div className="battle-stage-body">
        <ul className="topic-cards">
          {choices.map((choice) => (
            <li key={choice.node}>
              <button type="button" disabled={busyNode !== null} aria-busy={busyNode === choice.node} onClick={() => onPick(choice.node)}>
                <strong>{choice.title}</strong>
                <span>{graphNodeById.get(choice.node)?.summary ?? ""}</span>
                <em>{busyNode === choice.node ? "Выбираем…" : "Выбрать"}</em>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function RoundIntro({ battle, round, resumed, onStart }: { battle: BattleState; round: BattleRoundView; resumed: boolean; onStart: () => void }) {
  const limits = "тест — 30 секунд, задача — 2–3 минуты";
  return (
    <section className="battle-stage battle-intro" aria-label="Начало раунда">
      <header className="battle-stage-head">
        <p className="eyebrow">{roundLabel(round)} · против {battle.opponent.name}</p>
        <h1>{round.topicTitle}</h1>
      </header>
      <div className="battle-stage-body">
        <ul className="battle-rules">
          <li><b>{QUESTIONS_PER_ROUND} вопроса:</b> {ROUND_TESTS} теста и {ROUND_NUMBERS} задача с числом.</li>
          <li><b>Время ограничено:</b> {limits}. Скорость очков не даёт.</li>
          <li><b>Таймер идёт на сервере:</b> перезагрузка страницы секунды не вернёт.</li>
        </ul>
      </div>
      <footer className="battle-stage-foot">
        <button className="primary-button" type="button" onClick={onStart}>{resumed ? "Продолжить раунд" : "Начать раунд"}</button>
      </footer>
    </section>
  );
}

/** Итог только что сыгранного раунда: мои вопросы и, если соперник уже ответил, его результат. */
export function RoundSummary({ battle, round, onContinue }: { battle: BattleState; round: BattleRoundView; onContinue: () => void }) {
  const theirKnown = round.theirResults !== undefined;
  return (
    <section className="battle-stage battle-summary" aria-label="Итог раунда">
      <header className="battle-stage-head">
        <p className="eyebrow">{roundLabel(round)} · {round.topicTitle}</p>
        <h1>{round.myCorrect} из {QUESTIONS_PER_ROUND}</h1>
        <p className="battle-lead">
          {theirKnown
            ? `${battle.opponent.name}: ${round.theirCorrect} из ${QUESTIONS_PER_ROUND}. ${round.myCorrect! > round.theirCorrect! ? "Раунд ваш!" : round.myCorrect! < round.theirCorrect! ? "Раунд у соперника." : "В раунде ничья."}`
            : `${battle.opponent.name} ещё не сыграл этот раунд: его результат появится после хода.`}
        </p>
      </header>
      <div className="battle-stage-body">
        <ul className="answer-list">
          {(round.mine ?? []).map((answer) => (
            <li key={answer.index} className={answer.correct ? "is-right" : "is-wrong"}>
              <span aria-hidden="true">{answer.correct ? "✓" : "✗"}</span>
              <div>
                <b>{answer.skill}</b>
                {!answer.correct && <p>Правильно: {answer.correctText}</p>}
              </div>
              {theirKnown && <em title={`${battle.opponent.name}`}>{round.theirResults![answer.index] ? "✓" : "✗"}</em>}
            </li>
          ))}
        </ul>
      </div>
      <footer className="battle-stage-foot">
        <button className="primary-button" type="button" onClick={onContinue}>Дальше</button>
      </footer>
    </section>
  );
}

export function WaitScreen({
  battle,
  myAvatar,
  myName,
  onExit,
  onRefresh,
  refreshing,
}: {
  battle: BattleState;
  myAvatar: BattleSummary["opponent"]["avatar"];
  myName: string;
  onExit: () => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  return (
    <section className="battle-stage battle-wait" aria-label="Ждём соперника">
      <header className="battle-stage-head">
        <p className="eyebrow">Ход соперника</p>
        <h1>Ждём {battle.opponent.name}</h1>
        <p className="battle-lead">На ход у него {hoursLeft(battle.turnDeadlineAt)}. Мы напишем в боте, когда он сходит, а этот экран обновится сам.</p>
      </header>
      <div className="battle-stage-body">
        <Scoreboard battle={battle} myAvatar={myAvatar} myName={myName} />
        <RoundStrip rounds={battle.rounds} />
      </div>
      <footer className="battle-stage-foot">
        <button className="secondary-button" type="button" disabled={refreshing} onClick={onRefresh}>{refreshing ? "Проверяем…" : "Обновить"}</button>
        <button className="primary-button" type="button" onClick={onExit}>К списку матчей</button>
      </footer>
    </section>
  );
}

function resultTexts(battle: BattleState): { tone: "win" | "draw" | "loss"; headline: string; eyebrow: string } {
  if (battle.status === "expired") return { tone: "draw", headline: "Матч не состоялся", eyebrow: "Время вышло у обоих" };
  if (battle.winner === "me") return { tone: "win", headline: "Победа!", eyebrow: "Борьба умов" };
  if (battle.winner === "them") return { tone: "loss", headline: "В этот раз проигрыш", eyebrow: "Борьба умов" };
  return { tone: "draw", headline: "Ничья", eyebrow: "Борьба умов" };
}

function resultSubline(battle: BattleState): string | undefined {
  if (battle.status === "expired") return "На ход было 24 часа, но никто не успел: матч закрыт без победителя.";
  if (!battle.reason) return undefined;
  if (battle.reason === "forfeit") {
    return battle.winner === "me" ? "Соперник не успел сделать ход за 24 часа: победа засчитана." : "Вы не успели сделать ход за 24 часа: матч засчитан сопернику.";
  }
  if (battle.reason === "draw") return "Дополнительный раунд тоже закончился вничью.";
  const who = battle.winner === "me" ? "Вы выиграли" : "Выиграл соперник";
  return `${who} ${REASON_TEXT[battle.reason]}.`;
}

export function MatchResult({
  battle,
  reward,
  base,
  myAvatar,
  myName,
  onReview,
  onExit,
}: {
  battle: BattleState;
  reward: BattleReward | null;
  base: string;
  myAvatar: BattleSummary["opponent"]["avatar"];
  myName: string;
  onReview: () => void;
  onExit: () => void;
}) {
  const texts = resultTexts(battle);
  const actions: ReactNode = (
    <>
      <button className="primary-button" type="button" onClick={onExit}>К списку матчей</button>
      <button className="secondary-button" type="button" onClick={onReview}>Разбор ошибок</button>
    </>
  );
  return (
    <RewardScreen
      tone={texts.tone}
      eyebrow={texts.eyebrow}
      headline={texts.headline}
      subline={resultSubline(battle)}
      lumens={reward?.lumens ?? 0}
      impulse={reward?.impulse ?? 0}
      achievements={reward?.achievements ?? []}
      equipHref={`${base}profile/`}
      actions={actions}
    >
      <Scoreboard battle={battle} myAvatar={myAvatar} myName={myName} />
      <RoundStrip rounds={battle.rounds} />
    </RewardScreen>
  );
}

/** Разбор матча: все мои ответы по раундам с правильным ответом и объяснением. */
export function MatchReview({ battle, onBack }: { battle: BattleState; onBack: () => void }) {
  const played = battle.rounds.filter((round) => round.mine);
  return (
    <section className="battle-stage battle-review" aria-label="Разбор матча">
      <header className="battle-stage-head">
        <p className="eyebrow">Разбор матча</p>
        <h1>Что запомнить</h1>
      </header>
      <div className="battle-stage-body">
        {!played.length && <p className="social-empty">Вы не успели сыграть ни одного раунда.</p>}
        {played.map((round) => (
          <article key={round.no} className="review-round">
            <h2>{roundLabel(round)} · {round.topicTitle} <small>{round.myCorrect}:{round.theirCorrect ?? "?"}</small></h2>
            <ul className="answer-list">
              {(round.mine ?? []).map((answer) => (
                <li key={answer.index} className={answer.correct ? "is-right" : "is-wrong"}>
                  <span aria-hidden="true">{answer.correct ? "✓" : "✗"}</span>
                  <div>
                    <b>{answer.skill}</b>
                    <p>{answer.prompt}</p>
                    {!answer.correct && <p>Правильно: <b>{answer.correctText}</b></p>}
                    {!answer.correct && answer.explanation && <p className="answer-why">{answer.explanation}</p>}
                  </div>
                  {round.theirResults && <em title={battle.opponent.name}>{round.theirResults[answer.index] ? "✓" : "✗"}</em>}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <footer className="battle-stage-foot">
        <button className="primary-button" type="button" onClick={onBack}>Назад</button>
      </footer>
    </section>
  );
}
