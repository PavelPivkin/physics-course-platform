import { useEffect, useState } from "react";
import type { Friend } from "../../types/social.ts";
import { AuthGate } from "./AccountPanel.tsx";
import { Currency } from "./Currency.tsx";
import { plural, SocialAvatar, useLoad } from "./socialShared.tsx";
import { duelsEnabled } from "../../lib/gamification/features.ts";
import { isTeachingRole } from "../../lib/account/roles.ts";
import { IconChart, IconEllipsis, IconPencil, IconPlus } from "../tasks/icons.tsx";
import { closeDropdown } from "../tasks/ui.tsx";
import { StudentDetails, StudentNameDialog, type StudentAction } from "./StudentDetails.tsx";
import { OrbitLoader } from "./OrbitLoader.tsx";
import { useAccount } from "./useAccount.ts";

const PENDING_INVITE_KEY = "physics-pending-invite";

export type RosterMode = "friends" | "students";

const ROSTER_COPY = {
  friends: {
    gate: "Войдите, чтобы дружить",
    inviteTitle: "Позови друга",
    inviteLabel: "Пригласить друга",
    codeField: "Код друга",
    added: "Друг добавлен.",
    already: "Вы уже дружите.",
    addError: "Не удалось добавить друга",
    listTitle: "Мои друзья",
    empty: "Пока пусто. Отправьте другу ссылку выше: когда он зайдёт, вы появитесь в списках друг у друга.",
    dev: "Тестовые друзья",
    devAdded: (count: number) => `Добавлено тестовых друзей: ${count}`,
    devExists: "Тестовые друзья уже добавлены.",
  },
  students: {
    gate: "Войдите, чтобы видеть учеников",
    inviteTitle: "Добавить ученика",
    inviteLabel: "Добавить ученика",
    codeField: "Код ученика",
    added: "Ученик добавлен.",
    already: "Этот ученик уже в списке.",
    addError: "Не удалось добавить ученика",
    listTitle: "Мои ученики",
    empty: "Пока пусто. Отправьте ученику ссылку выше: когда он зайдёт по ней, он появится в списке.",
  },
} as const;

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

function FriendCard({
  friend,
  mode,
  busy,
  onChallenge,
  onStudentAction,
}: {
  friend: Friend;
  mode: RosterMode;
  busy: boolean;
  onChallenge: (friend: Friend) => void;
  onStudentAction: (friend: Friend, action: StudentAction) => void;
}) {
  return (
    <li className="list-row">
      <SocialAvatar avatar={friend.avatar} name={friend.displayName} size={48} />
      <div className="friend-main list-col-grow">
        <strong className="friend-name">{(mode === "students" && friend.label) || friend.displayName}</strong>
        <p className="friend-meta">
          <Currency kind="streak" amount={friend.streak} />
          <Currency kind="impulse" amount={friend.totalImpulse} />
        </p>
        {(friend.doneToday || friend.pairStreak > 0) && (
          <p className="friend-badges">
            {friend.doneToday && <span className="badge badge-sm badge-success">Сегодня занимался(ась)</span>}
            {friend.pairStreak > 0 && (
              <span className="badge badge-sm badge-primary">
                Парная серия: {friend.pairStreak} {plural(friend.pairStreak, "день", "дня", "дней")}
              </span>
            )}
          </p>
        )}
      </div>
      {(mode === "students" || duelsEnabled()) && (
        <div className="friend-actions">
          {mode === "students" ? (
            <div className="dropdown dropdown-end">
              <button className="btn btn-outline btn-square btn-sm" type="button" aria-label={`Действия: ${friend.label || friend.displayName}`}>
                <IconEllipsis className="size-6" />
              </button>
              <ul tabIndex={0} className="dropdown-content menu z-30 w-56 max-w-[calc(100vw-2rem)] rounded-box border border-base-content/20 bg-base-200 p-2 shadow-lg">
                <li><button type="button" onClick={() => { closeDropdown(); onStudentAction(friend, "analytics"); }}><IconChart className="size-5" />Аналитика</button></li>
                <li><button type="button" onClick={() => { closeDropdown(); onStudentAction(friend, "homework"); }}><IconPlus className="size-5" />Задать ДЗ</button></li>
                <li><button type="button" onClick={() => { closeDropdown(); onStudentAction(friend, "rename"); }}><IconPencil className="size-5" />Редактировать имя</button></li>
              </ul>
            </div>
          ) : (
            <button className="btn btn-outline btn-quiet btn-sm" type="button" disabled={busy} onClick={() => onChallenge(friend)}>
              Вызвать на дуэль
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function FriendsContent({ base, mode }: { base: string; mode: RosterMode }) {
  const text = ROSTER_COPY[mode];
  const { account, state } = useAccount();
  const api = account.client!;
  const me = state.me!;
  const list = useLoad(() => mode === "students" ? api.students().then((result) => result.students) : api.friends().then((result) => result.friends), 30_000);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [code, setCode] = useState("");
  const [busyId, setBusyId] = useState("");
  const [copied, setCopied] = useState("");
  const [selected, setSelected] = useState<{ student: Friend; action: "analytics" | "homework" } | null>(null);
  const [renaming, setRenaming] = useState<Friend | null>(null);
  const studentAction = (student: Friend, action: StudentAction) => {
    if (action === "rename") setRenaming(student);
    else { setSelected({ student, action }); window.scrollTo({ top: 0 }); }
  };

  const report = (message: string, isError = false) => {
    setNotice(isError ? "" : message);
    setProblem(isError ? message : "");
  };

  const accept = async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    try {
      const result = await api.acceptInvite(trimmed);
      report(result.created ? text.added : text.already);
      setCode("");
      await list.reload();
    } catch (error) {
      report(error instanceof Error ? error.message : text.addError, true);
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
    const friends = ROSTER_COPY.friends;
    try {
      const result = await api.devBefriend();
      report(result.created ? friends.devAdded(result.created) : friends.devExists);
      await list.reload();
    } catch (error) {
      report(error instanceof Error ? error.message : "Не удалось добавить", true);
    }
  };

  const links = [
    { key: "site", label: "Инвайт", value: me.invite.site },
    { key: "max", label: "Позвать в MAX", value: me.invite.max },
    { key: "telegram", label: "Позвать в Telegram", value: me.invite.telegram },
  ].filter((item): item is { key: string; label: string; value: string } => Boolean(item.value));

  const friends = list.data ?? [];
  if (selected) return <StudentDetails key={selected.student.id} student={friends.find((student) => student.id === selected.student.id) ?? selected.student} initialView={selected.action} base={base} onBack={() => setSelected(null)} />;

  return (
    <>
      <section className="social-card" aria-label={text.inviteLabel}>
        <h3>{text.inviteTitle}</h3>
        <div className="invite-row">
          <span className="invite-label">Ваш код</span>
          <button className="code-chip" type="button" onClick={() => void copy("code", me.friendCode)}>{me.friendCode}</button>
          {copied === "code" && <span className="invite-copied" role="status">скопирован</span>}
        </div>
        {links.length > 0 && (
          <div className="invite-links">
            {links.map((link) => (
              <button key={link.key} className="btn btn-outline btn-quiet btn-sm" type="button" onClick={() => void copy(link.key, link.value)}>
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
          <label className="invite-add-field">
            <span>{text.codeField}</span>
            <div className="join w-full">
              <input
                className="input join-item min-w-0 flex-1"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                maxLength={20}
                autoComplete="off"
                spellCheck={false}
                placeholder="Например, AB12CD"
              />
              <button className="btn btn-primary join-item" type="submit" disabled={code.trim().length < 4}>Добавить</button>
            </div>
          </label>
        </form>
        {notice && <div className="alert alert-success" role="status"><span>{notice}</span></div>}
        {problem && <div className="alert alert-error" role="alert"><span>{problem}</span></div>}
      </section>

      <section className="social-card" aria-label={text.listTitle}>
        <div className="social-card-head">
          <h3>{text.listTitle}</h3>
          {state.dev && mode === "friends" && (
            <button className="btn btn-outline btn-quiet btn-sm" type="button" onClick={() => void befriendDev()} title="Режим разработки: тестовые друзья-боты">
              {ROSTER_COPY.friends.dev}
            </button>
          )}
        </div>
        {list.loading && friends.length === 0 && (
          <p className="social-empty" role="status">
            <OrbitLoader size="sm" /> Загружаем…
          </p>
        )}
        {list.error && <div className="alert alert-error" role="alert"><span>{list.error}</span></div>}
        {!list.loading && !friends.length && !list.error && (
          <p className="social-empty">{text.empty}</p>
        )}
        {friends.length > 0 && (
          <ul className="list friend-list">
            {friends.map((friend) => (
              <FriendCard key={friend.id} friend={friend} mode={mode} busy={busyId === friend.id} onChallenge={challenge} onStudentAction={studentAction} />
            ))}
          </ul>
        )}
      </section>
      {renaming && <StudentNameDialog key={renaming.id} student={renaming} onClose={() => setRenaming(null)} onSaved={list.reload} />}
    </>
  );
}

function RosterAccess({ base, mode }: { base: string; mode: RosterMode }) {
  const { state } = useAccount();
  if (mode === "students" && !isTeachingRole(state.me?.role)) return <p className="social-empty">Список учеников доступен преподавателю.</p>;
  return <FriendsContent base={base} mode={mode} />;
}

export default function FriendsPage({ base, mode = "friends" }: { base: string; mode?: RosterMode }) {
  useEffect(rememberInviteFromUrl, []);
  return (
    <AuthGate title={ROSTER_COPY[mode].gate}>
      <RosterAccess base={base} mode={mode} />
    </AuthGate>
  );
}
