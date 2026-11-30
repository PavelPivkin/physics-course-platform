import { useEffect, useState } from "react";
import type { Friend } from "../../types/social.ts";
import { AuthGate } from "./AccountPanel.tsx";
import { plural, SocialAvatar, SocialTabs, useLoad } from "./socialShared.tsx";
import { useAccount } from "./useAccount.ts";

const PENDING_INVITE_KEY = "physics-pending-invite";
const number = new Intl.NumberFormat("ru-RU");

/** Код друга из ссылки `?invite=…` запоминаем до входа: после входа он применится сам. */
function rememberInviteFromUrl() {
  try {
    const code = new URLSearchParams(window.location.search).get("invite");
    if (code) window.sessionStorage.setItem(PENDING_INVITE_KEY, code.trim().slice(0, 20));
  } catch {
    // Без sessionStorage код придётся ввести вручную.
  }
}

function takePendingInvite(): string {
  try {
    const code = window.sessionStorage.getItem(PENDING_INVITE_KEY) ?? "";
    window.sessionStorage.removeItem(PENDING_INVITE_KEY);
    return code;
  } catch {
    return "";
  }
}

function FriendCard({ friend, busy, onChallenge }: { friend: Friend; busy: boolean; onChallenge: (friend: Friend) => void }) {
  return (
    <li className="friend-card">
      <SocialAvatar avatar={friend.avatar} name={friend.displayName} size={56} />
      <div className="friend-main">
        <strong className="friend-name">{friend.displayName}</strong>
        <p className="friend-meta">
          <span>Серия: {friend.streak} {plural(friend.streak, "день", "дня", "дней")}</span>
          <span>За неделю: {number.format(friend.weeklyImpulse)} имп.</span>
        </p>
        <p className="friend-badges">
          <span className={`social-chip${friend.doneToday ? " is-good" : ""}`}>{friend.doneToday ? "Сегодня занимался(ась)" : "Сегодня ещё нет"}</span>
          {friend.pairStreak > 0 && <span className="social-chip is-pair">Парная серия: {friend.pairStreak} {plural(friend.pairStreak, "день", "дня", "дней")}</span>}
        </p>
      </div>
      <button className="secondary-button" type="button" disabled={busy} onClick={() => onChallenge(friend)}>Вызвать на дуэль</button>
    </li>
  );
}

function FriendsContent({ base }: { base: string }) {
  const { account, state } = useAccount();
  const api = account.client!;
  const me = state.me!;
  const list = useLoad(() => api.friends().then((result) => result.friends), 30_000);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [code, setCode] = useState("");
  const [busyId, setBusyId] = useState("");
  const [copied, setCopied] = useState("");

  const report = (message: string, isError = false) => {
    setNotice(isError ? "" : message);
    setProblem(isError ? message : "");
  };

  const accept = async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    try {
      const result = await api.acceptInvite(trimmed);
      report(result.created ? "Друг добавлен." : "Вы уже дружите.");
      setCode("");
      await list.reload();
    } catch (error) {
      report(error instanceof Error ? error.message : "Не удалось добавить друга", true);
    }
  };

  useEffect(() => {
    const pending = takePendingInvite();
    if (!pending) return;
    void accept(pending).then(() => {
      const url = new URL(window.location.href);
      url.searchParams.delete("invite");
      window.history.replaceState({}, "", url.toString());
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const challenge = async (friend: Friend) => {
    setBusyId(friend.id);
    try {
      const duel = await api.createDuel(friend.id);
      window.location.assign(`${base}duels/?play=${encodeURIComponent(duel.id)}`);
    } catch (error) {
      report(error instanceof Error ? error.message : "Не удалось вызвать на дуэль", true);
      setBusyId("");
    }
  };

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
    } catch {
      setCopied("");
    }
  };

  const befriendDev = async () => {
    try {
      const result = await api.devBefriend();
      report(result.created ? `Добавлено тестовых друзей: ${result.created}` : "Тестовые друзья уже добавлены.");
      await list.reload();
    } catch (error) {
      report(error instanceof Error ? error.message : "Не удалось добавить", true);
    }
  };

  const links = [
    { key: "site", label: "Ссылка на сайт", value: me.invite.site },
    { key: "max", label: "Ссылка в MAX", value: me.invite.max },
    { key: "telegram", label: "Ссылка в Telegram", value: me.invite.telegram },
  ].filter((item): item is { key: string; label: string; value: string } => Boolean(item.value));

  const friends = list.data ?? [];

  return (
    <>
      <section className="social-card" aria-label="Пригласить друга">
        <h2>Позови друга</h2>
        <p className="social-lead">Друзья дают парную серию, дуэли и напоминания в боте. Поделитесь ссылкой или кодом: друг нажмёт на неё, войдёт через бота, и вы окажетесь в друзьях.</p>
        <div className="invite-row">
          <span className="invite-label">Ваш код</span>
          <button className="code-chip" type="button" onClick={() => void copy("code", me.friendCode)}>{me.friendCode}</button>
          {copied === "code" && <span className="invite-copied" role="status">скопирован</span>}
        </div>
        {links.length > 0 && (
          <div className="invite-links">
            {links.map((link) => (
              <button key={link.key} className="secondary-button" type="button" onClick={() => void copy(link.key, link.value)}>
                {copied === link.key ? "Скопировано" : link.label}
              </button>
            ))}
          </div>
        )}
        <form
          className="invite-add"
          onSubmit={(event) => {
            event.preventDefault();
            void accept(code);
          }}
        >
          <label>
            <span>Код друга</span>
            <input value={code} onChange={(event) => setCode(event.target.value)} maxLength={20} autoComplete="off" spellCheck={false} placeholder="Например, AB12CD" />
          </label>
          <button className="primary-button" type="submit" disabled={code.trim().length < 4}>Добавить</button>
        </form>
        {notice && <p className="social-notice" role="status">{notice}</p>}
        {problem && <p className="room-error" role="alert">{problem}</p>}
      </section>

      <section className="social-card" aria-label="Мои друзья">
        <div className="social-card-head">
          <h2>Мои друзья</h2>
          {state.dev && (
            <button className="secondary-button" type="button" onClick={() => void befriendDev()} title="Режим разработки: тестовые друзья-боты">
              Тестовые друзья
            </button>
          )}
        </div>
        {list.loading && <p className="social-empty" role="status">Загружаем…</p>}
        {list.error && <p className="room-error" role="alert">{list.error}</p>}
        {!list.loading && !friends.length && !list.error && (
          <p className="social-empty">Пока пусто. Отправьте другу ссылку выше: когда он зайдёт, вы появитесь в списках друг у друга.</p>
        )}
        {friends.length > 0 && (
          <ul className="friend-list">
            {friends.map((friend) => (
              <FriendCard key={friend.id} friend={friend} busy={busyId === friend.id} onChallenge={challenge} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function FriendsPage({ base }: { base: string }) {
  useEffect(rememberInviteFromUrl, []);
  return (
    <div className="social-page">
      <header className="social-head">
        <p className="eyebrow">Социальный режим</p>
        <h1>Друзья</h1>
      </header>
      <SocialTabs base={base} active="friends" />
      <AuthGate title="Войдите, чтобы дружить">
        <FriendsContent base={base} />
      </AuthGate>
    </div>
  );
}
