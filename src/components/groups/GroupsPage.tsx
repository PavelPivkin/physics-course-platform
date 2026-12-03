import { useCallback, useEffect, useState } from "react";
import type { Group, GroupKind } from "../../types/social.ts";
import { groupKindLabel, lastActiveLabel, parseInviteToken } from "../../lib/groups/groupUtils.ts";
import { AuthGate } from "../gamification/AccountPanel.tsx";
import { plural, ProfileTabs, useLoad } from "../gamification/socialShared.tsx";
import { useAccount } from "../gamification/useAccount.ts";
import GroupScreen from "./GroupScreen.tsx";
import { KindSwitch } from "./GroupSettings.tsx";

/** Выбранная группа лежит в адресе (`?g=…`): ссылку можно сохранить, «Назад» в браузере работает. */
function useSelectedGroup(): [string | null, (id: string | null) => void] {
  const read = () => new URLSearchParams(window.location.search).get("g");
  const [selected, setSelected] = useState<string | null>(read);

  useEffect(() => {
    const onPop = () => setSelected(read());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const select = useCallback((id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("g", id);
    else url.searchParams.delete("g");
    window.history.pushState({}, "", url.toString());
    setSelected(id);
    window.scrollTo({ top: 0 });
  }, []);

  return [selected, select];
}

function GroupCard({ group, onOpen }: { group: Group; onOpen: (id: string) => void }) {
  const isTeacher = group.role === "teacher";
  const count = group.studentCount ?? 0;
  return (
    <li>
      <button className="group-card" type="button" onClick={() => onOpen(group.id)}>
        <strong className="friend-name">{group.title}</strong>
        <span className="friend-badges">
          <span className="social-chip">{groupKindLabel(group.kind)}</span>
          {group.archived && <span className="social-chip is-them">В архиве</span>}
        </span>
        <span className="friend-meta">
          {isTeacher ? (
            <>
              <span>{count} {plural(count, "ученик", "ученика", "учеников")}</span>
              {count > 0 && <span>Активность: {lastActiveLabel(group.lastActiveAt)}</span>}
            </>
          ) : (
            <span>Преподаватель: {group.teachers.join(", ") || "не указан"}</span>
          )}
        </span>
      </button>
    </li>
  );
}

function CreateGroupForm({ onCreated }: { onCreated: (group: Group) => void }) {
  const { account } = useAccount();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<GroupKind>("class");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const submit = async () => {
    setBusy(true);
    setProblem("");
    try {
      const group = await account.client!.createGroup({ title: title.trim(), kind });
      setTitle("");
      onCreated(group);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось создать группу");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="social-card" aria-label="Создать группу">
      <h2>Новая группа</h2>
      <form className="invite-add" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <label>
          <span>Название</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} autoComplete="off" placeholder="Например, ОГЭ-2027, вторник" />
        </label>
        <KindSwitch value={kind} onChange={setKind} />
        <button className="primary-button" type="submit" disabled={busy || !title.trim()}>Создать группу</button>
      </form>
      <p className="social-hint">«Группа» — обычные занятия. «Когорта интенсива» — поток, который проходит интенсив вместе. Тип можно поменять позже. После создания появится ссылка-приглашение для учеников.</p>
      {problem && <p className="room-error" role="alert">{problem}</p>}
    </section>
  );
}

function JoinByLink({ base }: { base: string }) {
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState("");
  return (
    <section className="social-card" aria-label="Вступить в группу">
      <h2>Вступить в группу</h2>
      <p className="social-lead">Преподаватель присылает ссылку-приглашение. Нажмите на неё или вставьте сюда.</p>
      <form
        className="invite-add"
        onSubmit={(event) => {
          event.preventDefault();
          const token = parseInviteToken(value);
          if (!token) {
            setProblem("Это не похоже на ссылку-приглашение. Скопируйте её целиком из сообщения преподавателя.");
            return;
          }
          window.location.assign(`${base}join/?c=${encodeURIComponent(token)}`);
        }}
      >
        <label>
          <span>Ссылка-приглашение</span>
          <input value={value} onChange={(event) => { setValue(event.target.value); setProblem(""); }} autoComplete="off" spellCheck={false} placeholder="https://…/join/?c=…" />
        </label>
        <button className="primary-button" type="submit" disabled={!value.trim()}>Продолжить</button>
      </form>
      {problem && <p className="room-error" role="alert">{problem}</p>}
    </section>
  );
}

function GroupsContent({ base }: { base: string }) {
  const { account, state } = useAccount();
  const [selected, select] = useSelectedGroup();
  const list = useLoad(() => account.client!.groups().then((result) => result.groups), 60_000);
  const isTeacher = state.me?.role === "teacher" || state.me?.role === "admin";
  const [devBusy, setDevBusy] = useState(false);
  const [devProblem, setDevProblem] = useState("");

  /** Режим разработки: сам становишься преподавателем и получаешь группу с ботами; роль подхватывается после перезагрузки. */
  const createDevGroup = async () => {
    setDevBusy(true);
    setDevProblem("");
    try {
      const group = await account.client!.devGroup();
      window.location.assign(`${window.location.pathname}?g=${encodeURIComponent(group.id)}`);
    } catch (error) {
      setDevProblem(error instanceof Error ? error.message : "Не удалось создать тестовую группу");
      setDevBusy(false);
    }
  };

  if (selected) {
    return <GroupScreen key={selected} id={selected} base={base} onBack={() => select(null)} onChanged={list.reload} />;
  }

  const groups = list.data ?? [];
  const teaching = groups.filter((group) => group.role === "teacher" && !group.archived);
  const archived = groups.filter((group) => group.role === "teacher" && group.archived);
  const learning = groups.filter((group) => group.role === "student");

  return (
    <>
      {isTeacher && <CreateGroupForm onCreated={(group) => { void list.reload(); select(group.id); }} />}

      <section className="social-card" aria-label="Мои группы">
        <h2>{isTeacher ? "Мои группы" : "Группы"}</h2>
        {list.loading && <p className="social-empty" role="status">Загружаем группы…</p>}
        {list.error && <p className="room-error" role="alert">{list.error}</p>}
        {!list.loading && !list.error && isTeacher && !teaching.length && (
          <p className="social-empty">Групп пока нет. Создайте первую выше, затем отправьте ученикам ссылку-приглашение.</p>
        )}
        {!list.loading && !list.error && !isTeacher && !learning.length && (
          <p className="social-empty">Вас пока нет ни в одной группе. Когда преподаватель пришлёт ссылку-приглашение, откройте её: группа появится здесь.</p>
        )}
        {isTeacher && teaching.length > 0 && (
          <ul className="group-list">{teaching.map((group) => <GroupCard key={group.id} group={group} onOpen={select} />)}</ul>
        )}
        {!isTeacher && learning.length > 0 && (
          <ul className="group-list">{learning.map((group) => <GroupCard key={group.id} group={group} onOpen={select} />)}</ul>
        )}
      </section>

      {isTeacher && learning.length > 0 && (
        <section className="social-card" aria-label="Группы, где я ученик">
          <h2>Я учусь в группах</h2>
          <ul className="group-list">{learning.map((group) => <GroupCard key={group.id} group={group} onOpen={select} />)}</ul>
        </section>
      )}

      {archived.length > 0 && (
        <details className="social-card group-archive">
          <summary>Архив ({archived.length})</summary>
          <ul className="group-list">{archived.map((group) => <GroupCard key={group.id} group={group} onOpen={select} />)}</ul>
        </details>
      )}

      {!isTeacher && <JoinByLink base={base} />}

      {state.dev && (
        <section className="social-card dev-panel" aria-label="Режим разработки">
          <h2>Режим разработки</h2>
          <p className="social-lead">Сделает вас преподавателем и создаст группу, в которой уже учатся тестовые боты.</p>
          <button className="secondary-button" type="button" disabled={devBusy} onClick={() => void createDevGroup()}>Тестовая группа с ботами</button>
          {devProblem && <p className="room-error" role="alert">{devProblem}</p>}
        </section>
      )}
    </>
  );
}

export default function GroupsPage({ base }: { base: string }) {
  return (
    <div className="social-page">
      <ProfileTabs base={base} active="groups" />
      <header className="social-head">
        <h1>Группы</h1>
      </header>
      <AuthGate title="Войдите, чтобы пользоваться группами">
        <GroupsContent base={base} />
      </AuthGate>
    </div>
  );
}
