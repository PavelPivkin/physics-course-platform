import { useState } from "react";
import { groupKindLabel } from "../../lib/groups/groupUtils.ts";
import { AuthGate } from "../gamification/AccountPanel.tsx";
import { ProfileTabs, useLoad } from "../gamification/socialShared.tsx";
import { useAccount } from "../gamification/useAccount.ts";

function JoinContent({ base }: { base: string }) {
  const { account } = useAccount();
  const token = new URLSearchParams(window.location.search).get("c")?.trim() ?? "";
  const preview = useLoad(() => (token ? account.client!.invitePreview(token) : Promise.reject(new Error("В ссылке нет приглашения. Попросите преподавателя прислать её ещё раз."))));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const groupsHref = (id?: string | null) => `${base}groups/${id ? `?g=${encodeURIComponent(id)}` : ""}`;

  const join = async () => {
    setBusy(true);
    setProblem("");
    try {
      const group = await account.client!.joinInvite(token);
      window.location.assign(groupsHref(group.id));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось вступить в группу");
      setBusy(false);
    }
  };

  if (preview.loading) return <p className="social-empty" role="status">Проверяем приглашение…</p>;

  const invite = preview.data;
  if (!invite) {
    return (
      <section className="social-card" aria-label="Приглашение недействительно">
        <h2>Приглашение не сработало</h2>
        <p className="room-error" role="alert">{preview.error || "Ссылка недействительна или вступление закрыто."}</p>
        <p className="social-lead">Возможно, преподаватель заменил ссылку или закрыл вступление. Попросите прислать новую.</p>
        <a className="secondary-button" href={groupsHref()}>К моим группам</a>
      </section>
    );
  }

  return (
    <section className="social-card" aria-label="Приглашение в группу">
      <p className="eyebrow">{groupKindLabel(invite.kind)}</p>
      <h2>{invite.title}</h2>
      {invite.teachers.length > 0 && <p className="social-lead">Преподаватель: {invite.teachers.join(", ")}</p>}
      {invite.alreadyMember ? (
        <>
          <p className="social-notice" role="status">Вы уже состоите в этой группе.</p>
          <a className="primary-button" href={groupsHref(invite.groupId)}>Открыть группу <span>→</span></a>
        </>
      ) : (
        <>
          <p className="social-lead">
            Вступая, вы разрешаете преподавателю видеть ваше имя в профиле, регулярность занятий (серию) и Импульс за неделю.
            Другие ученики группы вас не увидят. Выйти можно в любой момент на странице «Группы».
          </p>
          <div className="member-actions">
            <button className="primary-button" type="button" disabled={busy} onClick={() => void join()}>Вступить в группу</button>
            <a className="secondary-button" href={groupsHref()}>Не сейчас</a>
          </div>
        </>
      )}
      {problem && <p className="room-error" role="alert">{problem}</p>}
    </section>
  );
}

export default function JoinPage({ base }: { base: string }) {
  return (
    <div className="social-page">
      <ProfileTabs base={base} active="groups" />
      <header className="social-head">
        <h1>Вступление в группу</h1>
      </header>
      <AuthGate title="Войдите, чтобы вступить в группу" guestText="Вход нужен, чтобы преподаватель увидел вас в составе группы. Пароль не нужен: войдите через бота, прогресс с этого устройства сохранится. Эта страница останется открытой.">
        <JoinContent base={base} />
      </AuthGate>
    </div>
  );
}
