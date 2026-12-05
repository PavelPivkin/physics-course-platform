import { useState } from "react";
import { achievements as allAchievements, winLadderAchievements } from "../../data/achievements.ts";
import { avatarItemById } from "../../data/avatarCatalog.ts";
import { WIN_LADDER } from "../../lib/battle/rules.ts";
import type { BattleSummary } from "../../types/battle.ts";
import { AchievementIcon } from "./AchievementIcon.tsx";
import { AuthGate } from "./AccountPanel.tsx";
import { hoursLeft, REASON_TEXT } from "./BattleScreens.tsx";
import { RankBadge } from "./RankBadge.tsx";
import { ProfileTabs, SocialAvatar, plural, useLoad } from "./socialShared.tsx";
import { useAccount } from "./useAccount.ts";
import { usePlayer } from "./usePlayer.ts";

function playHref(base: string, id: string) {
  return `${base}battle/play/?id=${encodeURIComponent(id)}`;
}

function BattleRow({ battle, base }: { battle: BattleSummary; base: string }) {
  const href = playHref(base, battle.id);
  let status: string;
  let action: string | null = null;
  if (battle.status === "open") {
    if (battle.nextAction === "pick") {
      status = `Ваш ход: выберите тему. ${hoursLeft(battle.turnDeadlineAt)}.`;
      action = "Выбрать тему";
    } else if (battle.nextAction === "play") {
      status = `Ваш ход: раунд ждёт. ${hoursLeft(battle.turnDeadlineAt)}.`;
      action = "Играть";
    } else {
      status = `Ход соперника, у него ${hoursLeft(battle.turnDeadlineAt)}.`;
      action = "Открыть";
    }
  } else if (battle.status === "finished") {
    status = battle.reason ? `${battle.winner === "me" ? "Победа" : battle.winner === "them" ? "Поражение" : "Ничья"} · ${REASON_TEXT[battle.reason]}` : "Завершён";
    action = battle.resultUnseen ? "Забрать награду" : "Разбор";
  } else {
    status = "Не состоялся: время вышло.";
  }
  return (
    <li className="duel-row battle-row">
      <SocialAvatar avatar={battle.opponent.avatar} name={battle.opponent.name} size={44} />
      <div className="duel-main">
        <strong>
          {battle.opponent.name} <RankBadge rank={battle.opponent.rank} compact />
        </strong>
        <p className="friend-meta">
          <span className="social-chip">{battle.score.me}:{battle.score.them}</span>
          <span>{status}</span>
        </p>
      </div>
      {action && <a className={battle.status === "open" && battle.nextAction !== "wait" || battle.resultUnseen ? "primary-button" : "secondary-button"} href={href}>{action}</a>}
    </li>
  );
}

function Ladder({ wins, owned }: { wins: number; owned: string[] }) {
  const have = new Set(owned);
  return (
    <ol className="ladder" aria-label="Награды за победы">
      {winLadderAchievements.map((step) => {
        const earned = have.has(step.id) || wins >= (step.wins ?? Infinity);
        return (
          <li key={step.id} className={earned ? "is-earned" : ""}>
            <AchievementIcon icon={step.icon} size={40} />
            <div>
              <strong>{step.title}</strong>
              <span>{step.wins} {plural(step.wins ?? 0, "победа", "победы", "побед")}</span>
              <small>{step.rewardItemIds.map((id) => avatarItemById.get(id)?.name).filter(Boolean).join(" · ")}</small>
            </div>
            <em>{earned ? "Получено" : `ещё ${Math.max(0, (step.wins ?? 0) - wins)}`}</em>
          </li>
        );
      })}
    </ol>
  );
}

function BattleContent({ base }: { base: string }) {
  const { account, state } = useAccount();
  const player = usePlayer();
  const api = account.client!;
  const list = useLoad(() => api.battles(), 15_000);
  const friends = useLoad(() => api.friends().then((result) => result.friends));
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const battles = list.data?.battles ?? [];
  const stats = list.data?.stats ?? { wins: 0, rank: 0, toNext: WIN_LADDER[0] };
  const mine = battles.filter((battle) => battle.status === "open" && battle.nextAction !== "wait");
  const theirs = battles.filter((battle) => battle.status === "open" && battle.nextAction === "wait");
  const done = battles.filter((battle) => battle.status !== "open");
  const busyFriends = new Set(battles.filter((battle) => battle.status === "open").map((battle) => battle.opponent.id));
  const behaviours = allAchievements.filter((item) => item.wins === undefined);
  const owned = player.progress.achievements ?? [];

  const challenge = async (friendId: string) => {
    setProblem("");
    setBusy(friendId);
    try {
      const created = await api.createBattle(friendId);
      window.location.href = playHref(base, created.id);
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : "Не удалось бросить вызов");
      setBusy(null);
    }
  };

  const botBattle = async () => {
    setProblem("");
    try {
      const created = await api.devBattle();
      window.location.href = playHref(base, created.id);
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : "Не удалось создать матч");
    }
  };

  return (
    <>
      <section className="social-card battle-hero" aria-label="Правила Борьбы умов">
        <div>
          <h2>Шесть раундов — два ума</h2>
          <p className="social-lead">
            Ходы по очереди, когда вам удобно: на ход — 24 часа. В раунде вы по очереди выбираете тему, затем играете 2 теста и 1 задачу с числом. Скорость очков не даёт: время только ограничивает ответ. Выигрывает тот, кто возьмёт больше раундов.
          </p>
        </div>
        <div className="battle-rank">
          <RankBadge rank={stats.rank} />
          <b>{stats.wins} {plural(stats.wins, "победа", "победы", "побед")}</b>
          <span>{stats.toNext === null ? "Вы на вершине лестницы" : `До следующей награды — ${stats.toNext}`}</span>
        </div>
        {state.dev && (
          <button className="secondary-button" type="button" onClick={() => void botBattle()} title="Режим разработки: бот-друг вызывает вас на Борьбу умов">
            Бот вызывает меня
          </button>
        )}
        {problem && <p className="room-error" role="alert">{problem}</p>}
      </section>

      {list.loading && <p className="social-empty" role="status">Загружаем…</p>}
      {list.error && <p className="room-error" role="alert">{list.error}</p>}

      {mine.length > 0 && (
        <section className="social-card" aria-label="Ваш ход">
          <h2>Ваш ход</h2>
          <ul className="duel-list">{mine.map((battle) => <BattleRow key={battle.id} battle={battle} base={base} />)}</ul>
        </section>
      )}
      {theirs.length > 0 && (
        <section className="social-card" aria-label="Ход соперника">
          <h2>Ход соперника</h2>
          <ul className="duel-list">{theirs.map((battle) => <BattleRow key={battle.id} battle={battle} base={base} />)}</ul>
        </section>
      )}

      <section className="social-card" aria-label="Бросить вызов">
        <h2>Бросить вызов другу</h2>
        {friends.loading && <p className="social-empty" role="status">Загружаем друзей…</p>}
        {friends.data && !friends.data.length && (
          <p className="social-empty">Друзей пока нет. <a href={`${base}friends/`}>Добавьте друга по коду</a>, и можно играть.</p>
        )}
        <ul className="duel-list">
          {(friends.data ?? []).map((friend) => (
            <li key={friend.id} className="duel-row">
              <SocialAvatar avatar={friend.avatar} name={friend.displayName} size={40} />
              <div className="duel-main"><strong>{friend.displayName}</strong></div>
              {busyFriends.has(friend.id) ? (
                <span className="friend-meta">Матч идёт</span>
              ) : (
                <button className="primary-button" type="button" disabled={busy !== null} onClick={() => void challenge(friend.id)}>
                  {busy === friend.id ? "Создаём…" : "Вызвать"}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {done.length > 0 && (
        <section className="social-card" aria-label="Завершённые матчи">
          <h2>Завершённые</h2>
          <ul className="duel-list">{done.map((battle) => <BattleRow key={battle.id} battle={battle} base={base} />)}</ul>
        </section>
      )}

      <section className="social-card" aria-label="Достижения">
        <h2>Награды за победы</h2>
        <Ladder wins={stats.wins} owned={owned} />
        <h3>Особые достижения</h3>
        <ul className="achievement-grid">
          {behaviours.map((item) => (
            <li key={item.id} className={owned.includes(item.id) ? "is-earned" : ""}>
              <AchievementIcon icon={item.icon} size={36} />
              <div>
                <strong>{item.title}</strong>
                <span>{item.description}</span>
              </div>
            </li>
          ))}
        </ul>
        <p className="social-hint">Предметы-награды открываются в <a href={`${base}profile/`}>студии образа</a>: фоны, рамки, спутники и надписи.</p>
      </section>
    </>
  );
}

export default function BattleHub({ base }: { base: string }) {
  return (
    <div className="social-page">
      <ProfileTabs base={base} active="battle" />
      <header className="social-head">
        <h1>Борьба умов</h1>
      </header>
      <AuthGate title="Войдите, чтобы играть в «Борьбу умов»">
        <BattleContent base={base} />
      </AuthGate>
    </div>
  );
}
