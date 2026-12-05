import { useState } from "react";
import type { Group, GroupMember } from "../../types/social.ts";
import { lastActiveLabel, memberSummary, memberTitle } from "../../lib/groups/groupUtils.ts";
import { Currency } from "../gamification/Currency.tsx";
import { plural, SocialAvatar, useLoad } from "../gamification/socialShared.tsx";
import { useAccount } from "../gamification/useAccount.ts";

function StudentCard({ member, group, onChanged, onOpenProgress }: { member: GroupMember; group: Group; onChanged: () => Promise<void>; onOpenProgress: (userId: string) => void }) {
  const { account } = useAccount();
  const api = account.client!;
  const [mode, setMode] = useState<"view" | "label" | "remove">("view");
  const [draft, setDraft] = useState(member.label ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const summary = memberSummary(member);
  const { title, subtitle } = memberTitle(member);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem("");
    try {
      await work();
      await onChanged();
      setMode("view");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось выполнить действие");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="friend-card member-card">
      <SocialAvatar avatar={member.avatar} name={member.displayName} size={56} />
      <div className="friend-main">
        <strong className="friend-name">{title}</strong>
        {subtitle && <span className="friend-meta">{subtitle}</span>}
        <p className="friend-meta">
          <span>Серия: {summary.streak} {plural(summary.streak, "день", "дня", "дней")}</span>
          <span>За неделю: <Currency kind="impulse" amount={summary.weeklyImpulse} /></span>
          <span>Был(а): {lastActiveLabel(member.lastActiveAt)}</span>
        </p>
        <p className="friend-badges">
          <span className={`social-chip${summary.doneToday ? " is-good" : ""}`}>{summary.doneToday ? "Сегодня занимался(ась)" : "Сегодня ещё нет"}</span>
        </p>
      </div>
      {!group.archived && mode === "view" && (
        <div className="member-actions">
          <button className="secondary-button" type="button" onClick={() => onOpenProgress(member.userId)}>Разбор по ОГЭ</button>
          <button className="secondary-button" type="button" onClick={() => { setDraft(member.label ?? ""); setMode("label"); }}>{member.label ? "Изменить подпись" : "Подпись"}</button>
          <button className="secondary-button" type="button" onClick={() => setMode("remove")}>Убрать</button>
        </div>
      )}
      {mode === "label" && (
        <form className="member-edit" onSubmit={(event) => { event.preventDefault(); void run(() => api.setGroupMemberLabel(group.id, member.userId, draft.trim() || null)); }}>
          <label>
            <span>Личная подпись (видна только преподавателям группы)</span>
            <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={40} autoFocus autoComplete="off" placeholder="Например, Маша К." />
          </label>
          <div className="member-actions">
            <button className="primary-button" type="submit" disabled={busy}>Сохранить</button>
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setMode("view")}>Отмена</button>
          </div>
        </form>
      )}
      {mode === "remove" && (
        <div className="member-edit">
          <p className="social-hint">Ученик потеряет доступ к доскам группы. Вернуться он сможет по ссылке-приглашению, если вы её не закроете.</p>
          <div className="member-actions">
            <button className="primary-button" type="button" disabled={busy} onClick={() => void run(() => api.removeGroupMember(group.id, member.userId))}>Убрать из группы</button>
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setMode("view")}>Отмена</button>
          </div>
        </div>
      )}
      {problem && <p className="room-error member-problem" role="alert">{problem}</p>}
    </li>
  );
}

/** Состав группы для преподавателя: ученики, их регулярность и личные подписи. */
export default function GroupRoster({ group, onOpenSettings, onOpenProgress }: { group: Group; onOpenSettings: () => void; onOpenProgress: (userId: string) => void }) {
  const { account } = useAccount();
  const api = account.client!;
  const list = useLoad(() => api.groupMembers(group.id).then((result) => result.members), 30_000);
  const members = list.data ?? [];
  const students = members.filter((member) => member.role === "student");
  const teachers = members.filter((member) => member.role === "teacher");
  const active = students.filter((member) => memberSummary(member).doneToday).length;

  return (
    <section className="social-card" aria-label="Ученики группы">
      <div className="social-card-head">
        <h2>Ученики</h2>
        {students.length > 0 && <span className="social-chip is-good">Сегодня занимались: {active} из {students.length}</span>}
      </div>
      {list.loading && <p className="social-empty" role="status">Загружаем состав…</p>}
      {list.error && <p className="room-error" role="alert">{list.error}</p>}
      {!list.loading && !students.length && !list.error && (
        <div className="group-empty">
          <p className="social-empty">В группе пока нет учеников. Отправьте им ссылку-приглашение: ученик войдёт, подтвердит вступление, и появится здесь.</p>
          {!group.archived && <button className="primary-button" type="button" onClick={onOpenSettings}>Открыть приглашение</button>}
        </div>
      )}
      {students.length > 0 && (
        <ul className="friend-list">
          {students.map((member) => <StudentCard key={member.userId} member={member} group={group} onChanged={list.reload} onOpenProgress={onOpenProgress} />)}
        </ul>
      )}
      {teachers.length > 1 && (
        <p className="social-hint">Преподаватели группы: {teachers.map((member) => member.displayName).join(", ")}.</p>
      )}
      {students.length > 0 && (
        <p className="social-hint">Регулярность — здесь, разбор по номерам бланка — во вкладке «Прогресс» или по кнопке у ученика.</p>
      )}
    </section>
  );
}
