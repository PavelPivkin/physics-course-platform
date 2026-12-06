import { Fragment, useState } from "react";
import type { Group } from "../../types/social.ts";
import { groupKindLabel } from "../../lib/groups/groupUtils.ts";
import { plural, useLoad } from "../gamification/socialShared.tsx";
import { useAccount } from "../gamification/useAccount.ts";
import GroupBoards from "./GroupBoards.tsx";
import GroupHomework from "./GroupHomework.tsx";
import GroupProgress from "./GroupProgress.tsx";
import GroupRoster from "./GroupRoster.tsx";
import GroupSettings from "./GroupSettings.tsx";

type Tab = "students" | "progress" | "homework" | "boards" | "settings";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "students", label: "Ученики" },
  { id: "progress", label: "Прогресс" },
  { id: "homework", label: "Домашка" },
  { id: "boards", label: "Доски" },
  { id: "settings", label: "Настройки" },
];

function StudentGroupView({ group, base, onLeft }: { group: Group; base: string; onLeft: () => void }) {
  const { account } = useAccount();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const leave = async () => {
    setBusy(true);
    setProblem("");
    try {
      await account.client!.leaveGroup(group.id);
      onLeft();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось выйти из группы");
      setBusy(false);
    }
  };

  return (
    <>
      <GroupHomework group={group} base={base} />
      <GroupBoards group={group} base={base} />
      <section className="social-card" aria-label="Выход из группы">
        <h2>Участие</h2>
        <p className="social-lead">Преподаватель группы видит вашу регулярность занятий и Импульс. Если вы вышли, он перестаёт их видеть, а доски группы закрываются.</p>
        {!confirm ? (
          <button className="secondary-button" type="button" onClick={() => setConfirm(true)}>Выйти из группы</button>
        ) : (
          <div className="member-actions">
            <button className="primary-button" type="button" disabled={busy} onClick={() => void leave()}>Выйти из группы</button>
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setConfirm(false)}>Остаться</button>
          </div>
        )}
        {problem && <p className="room-error" role="alert">{problem}</p>}
      </section>
    </>
  );
}

/** Одна группа: для преподавателя — состав, домашка, доски и настройки; для ученика — работы, доски и выход. */
export default function GroupScreen({ id, base, onBack, onChanged }: { id: string; base: string; onBack: () => void; onChanged: () => Promise<void> }) {
  const { account } = useAccount();
  const loaded = useLoad(() => account.client!.group(id));
  const [tab, setTab] = useState<Tab>("students");
  const [progressUserId, setProgressUserId] = useState<string | null>(null);
  const group = loaded.data;

  const reload = async () => {
    await Promise.all([loaded.reload(), onChanged()]);
  };

  const back = (
    <button className="link-button group-back" type="button" onClick={onBack}>← Все группы</button>
  );

  if (loaded.loading) return <>{back}<p className="social-empty" role="status">Загружаем группу…</p></>;
  if (!group) {
    return (
      <>
        {back}
        <p className="room-error" role="alert">{loaded.error || "Группа не найдена."}</p>
      </>
    );
  }

  const isTeacher = group.role === "teacher";

  return (
    <>
      {back}
      <header className="group-head">
        <h2>{group.title}</h2>
        <p className="friend-badges">
          <span className="social-chip">{groupKindLabel(group.kind)}</span>
          {group.archived && <span className="social-chip is-them">В архиве</span>}
          {isTeacher
            ? <span className="social-chip">{group.studentCount ?? 0} {plural(group.studentCount ?? 0, "ученик", "ученика", "учеников")}</span>
            : group.teachers.length > 0 && <span className="social-chip">Преподаватель: {group.teachers.join(", ")}</span>}
        </p>
      </header>
      {loaded.error && <p className="room-error" role="alert">{loaded.error}</p>}
      {isTeacher ? (
        <>
          <div className="tabs tabs-lift group-tabs">
            {TABS.map((item) => (
              <Fragment key={item.id}>
                <input
                  type="radio"
                  name="group-section"
                  className="tab"
                  aria-label={item.label}
                  autoComplete="off"
                  checked={tab === item.id}
                  onChange={() => setTab(item.id)}
                />
                <div className="tab-content bg-base-100 border-base-300 p-6 group-panel">
                  {tab === "students" && item.id === "students" && (
                    <GroupRoster
                      group={group}
                      onOpenSettings={() => setTab("settings")}
                      onOpenProgress={(userId) => { setProgressUserId(userId); setTab("progress"); }}
                    />
                  )}
                  {tab === "progress" && item.id === "progress" && (
                    <GroupProgress groupId={group.id} base={base} selectedUserId={progressUserId} onSelectUser={setProgressUserId} />
                  )}
                  {tab === "homework" && item.id === "homework" && <GroupHomework group={group} base={base} />}
                  {tab === "boards" && item.id === "boards" && <GroupBoards group={group} base={base} />}
                  {tab === "settings" && item.id === "settings" && <GroupSettings group={group} base={base} onChanged={reload} />}
                </div>
              </Fragment>
            ))}
          </div>
        </>
      ) : (
        <StudentGroupView group={group} base={base} onLeft={() => { void onChanged().then(onBack); }} />
      )}
    </>
  );
}
