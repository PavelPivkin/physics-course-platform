import { useEffect, useState } from "react";
import { getAccount } from "../../lib/gamification/account.ts";
import { LocalBoards } from "../../lib/boards/local.ts";
import { boardFilters, boardLibraryView, type BoardFilter } from "../../lib/boards/library.ts";
import type { BoardContact, BoardMember, BoardSummary } from "../../types/boards.ts";
import BoardDialog from "./BoardDialog.tsx";
import BoardLinkSettings from "./BoardLinkSettings.tsx";
import type { Group } from "../../types/social.ts";

export default function BoardLibrary({ base }: { base: string }) {
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [filter, setFilter] = useState<BoardFilter>("all");
  const [message, setMessage] = useState("Загружаем доски…");
  const [failed, setFailed] = useState(false);
  const [cloud, setCloud] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState("");
  const [groupDraft, setGroupDraft] = useState<string | null>(null);
  const [selected, setSelected] = useState<BoardSummary | null>(null);
  const [members, setMembers] = useState<BoardMember[]>([]);
  const [code, setCode] = useState("");
  const [contacts, setContacts] = useState<BoardContact[]>([]);
  const [person, setPerson] = useState("");
  const [deleting, setDeleting] = useState<BoardSummary | null>(null);
  const [role, setRole] = useState<"viewer" | "editor">("viewer");
  const account = getAccount();
  useEffect(() => {
    let generation = 0;
    async function load() {
      const current = ++generation;
      setReady(false); setSelected(null); setDeleting(null); setMembers([]); setBoards([]); setGroups([]); setContacts([]); setPerson(""); setCode("");
      setFailed(false); setMessage("Загружаем доски…");
      const state = account.getState();
      if (state.status === "connecting") return;
      if (state.status === "offline") { setFailed(true); setMessage("Не удалось связаться с сервером. Проверьте подключение и повторите загрузку."); return; }
      try {
        const online = Boolean(state.me);
        const next = online ? (await account.client!.boards()).boards : new LocalBoards(localStorage).list();
        // Группы нужны для подписей и выбора группы; старый сервер без групп не должен ломать список досок.
        const nextGroups = online ? await account.client!.groups().then((result) => result.groups).catch(() => []) : [];
        if (current !== generation) return;
        setBoards(next); setGroups(nextGroups); setCloud(online); setReady(true);
        setMessage(online ? "" : "Гостевые доски сохраняются в этом браузере. Для совместного доступа войдите в аккаунт.");
        if (online) {
          const result = await account.client!.boardContacts();
          if (current !== generation) return;
          setContacts(result.contacts);
        }
        const manage = new URLSearchParams(location.search).get("manage");
        const board = next.find((b) => b.id === manage && b.role === "owner");
        if (board && online) {
          const result = await account.client!.boardMembers(board.id);
          if (current !== generation) return;
          setSelected(board); setGroupDraft(null); setMembers(result.members);
        }
      } catch (error) {
        if (current === generation) {
          setFailed(true);
          setMessage(error instanceof Error ? error.message : "Не удалось загрузить доски. Попробуйте ещё раз.");
        }
      }
    }
    const unsubscribe = account.subscribe(() => void load());
    void account.init().then(load);
    return () => { generation++; unsubscribe(); };
  }, []);

  async function act(work: () => Promise<void>) {
    setBusy(true); setFailed(false);
    try { await work(); } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : "Не удалось выполнить действие"); }
    finally { setBusy(false); }
  }
  const teachingGroups = groups.filter((group) => group.role === "teacher" && !group.archived);
  const groupTitle = (id?: string | null) => (id ? groups.find((group) => group.id === id)?.title : undefined);
  const openHref = (id: string) => `${base}canvas/?board=${encodeURIComponent(id)}`;
  const { hasFilters, activeFilter, visibleBoards } = boardLibraryView(boards, filter);
  return <div className="board-library">
    {ready && hasFilters && <div className="join boards-filter" role="group" aria-label="Какие доски показать">
      {boardFilters.map(({ value, label }) => <button
        key={value}
        className={`btn join-item${activeFilter === value ? " btn-active" : ""}`}
        type="button"
        aria-pressed={activeFilter === value}
        aria-controls="boards-list"
        onClick={() => { setFilter(value); setSelected(null); setMembers([]); }}
      >{label}</button>)}
    </div>}
    {(message || failed) && <div>
      <p role={failed ? "alert" : "status"}>{message}</p>
      {failed && <button className="secondary-button" type="button" onClick={() => location.reload()}>Повторить загрузку</button>}
    </div>}
    <form className="boards-form" onSubmit={(event) => { event.preventDefault(); void act(async () => {
      const board = cloud ? await account.client!.createBoard({ title, ...(groupId ? { groupId } : {}) }) : new LocalBoards(localStorage).create({ title });
      location.assign(openHref(board.id));
    }); }}>
      <label>Название новой доски<input value={title} maxLength={160} placeholder="Например, разбор домашней работы" onChange={(e) => setTitle(e.target.value)} /></label>
      {cloud && teachingGroups.length > 0 && <label>Для кого доска<select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
        <option value="">Только для меня</option>
        {teachingGroups.map((group) => <option key={group.id} value={group.id}>Группа «{group.title}»</option>)}
      </select></label>}
      <button className="primary-button" disabled={!ready || busy}>Создать доску</button>
    </form>
    {ready && boards.length === 0 && <p>Досок пока нет. Создайте свободную доску или откройте задачу из теории.</p>}
    {ready && boards.length > 0 && <p>Ваши доски и доски, которыми с вами поделились.</p>}
    <ul className="boards-list" id="boards-list">{visibleBoards.map((board) => <li className="saved-board" key={board.id}>
      <div className="board-description">
      <h2>{board.title}</h2>
      <p>{board.role === "owner" ? "Моя доска" : board.role === "editor" ? "Доступно редактирование" : "Только просмотр"}{groupTitle(board.groupId) ? ` · Группа «${groupTitle(board.groupId)}»` : ""} · {new Date(board.updatedAt).toLocaleDateString("ru")}</p>
      </div><div className="board-actions">
      <a className="secondary-button" href={openHref(board.id)}>Открыть</a>
      {cloud && board.role === "owner" && <button type="button" disabled={busy} onClick={() => void act(async () => {
        const result = await account.client!.boardMembers(board.id); setSelected(board); setGroupDraft(null); setMembers(result.members); setMessage(""); setPerson(""); setCode("");
      })}>Настроить доступ</button>}
      {board.role === "owner" && <button disabled={busy} onClick={() => { setDeleting(board); setMessage(""); setFailed(false); }}>Удалить</button>}
      </div>
    </li>)}</ul>
    {selected && <BoardDialog title={`Доступ: ${selected.title}`} busy={busy} close={() => setSelected(null)}><section className="board-access" aria-label="Доступ к доске">
      {message && <p role={failed ? "alert" : "status"}>{message}</p>}
      <p>Вы — единственный владелец. Участники могут просматривать или редактировать доску; управлять доступом можете только вы.</p>
      {(teachingGroups.length > 0 || selected.groupId) && <form className="boards-form" onSubmit={(event) => { event.preventDefault(); void act(async () => {
        const next = groupDraft === null ? selected.groupId ?? "" : groupDraft;
        const result = await account.client!.setBoardGroup(selected.id, next || null);
        setBoards((items) => items.map((item) => item.id === selected.id ? { ...item, groupId: result.groupId } : item));
        setSelected({ ...selected, groupId: result.groupId }); setGroupDraft(null);
        setMessage(result.groupId ? "Доска доступна участникам группы" : "Доска снова только для вас и тех, кому вы открыли доступ");
      }); }}>
        <label>Группа<select value={groupDraft === null ? selected.groupId ?? "" : groupDraft} onChange={(e) => setGroupDraft(e.target.value)}>
          <option value="">Без группы</option>
          {groups.filter((group) => group.role === "teacher" && (!group.archived || group.id === selected.groupId)).map((group) => <option key={group.id} value={group.id}>Группа «{group.title}»</option>)}
        </select></label>
        <button disabled={busy || groupDraft === null}>Сохранить группу</button>
      </form>}
      {selected.groupId && <p>Участникам выбранной активной группы доступно редактирование. Личные права и права по ссылке действуют независимо от группы.</p>}
      {teachingGroups.length === 0 && !selected.groupId && <section><h3>Группы</h3><p>Нет доступных для выбора групп. Создать группу и управлять её составом можно в разделе «Группы» профиля.</p></section>}
      <p>Личная ссылка для участников с уже выданным доступом:</p>
      <input aria-label="Ссылка на доску" readOnly value={new URL(openHref(selected.id), location.origin).href} onFocus={(e) => e.target.select()} />
      <form className="boards-form" onSubmit={(event) => { event.preventDefault(); void act(async () => {
        await account.client!.setBoardAccess(selected.id, { ...(person ? { userId: person } : { friendCode: code }), role });
        setMembers((await account.client!.boardMembers(selected.id)).members); setCode(""); setMessage("Доступ сохранён");
      }); }}>
        <label>Ученик или другой пользователь<select value={person} onChange={(e) => setPerson(e.target.value)}><option value="">Указать код пользователя</option>{contacts.map((contact) => <option key={contact.userId} value={contact.userId}>{contact.displayName}</option>)}</select></label>
        {!person && <label>Код пользователя из профиля<input required value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} /></label>}
        <label>Права<select value={role} onChange={(e) => setRole(e.target.value as typeof role)}><option value="viewer">Просмотр</option><option value="editor">Редактирование</option></select></label>
        <button disabled={busy}>Предоставить доступ</button>
      </form>
      <h3>Личный доступ</h3>
      <p>Отзыв личного доступа не отменяет доступ через группу или действующую ссылку.</p>
      <ul>{members.map((member) => <li key={member.userId}>
        <span>{member.displayName} · {member.role === "editor" ? "Редактирование" : "Просмотр"}</span>
        <button disabled={busy} onClick={() => void act(async () => {
          await account.client!.setBoardAccess(selected.id, { userId: member.userId, role: member.role === "editor" ? "viewer" : "editor" });
          setMembers((await account.client!.boardMembers(selected.id)).members);
        })}>Изменить права</button>
        <button disabled={busy} onClick={() => void act(async () => {
          await account.client!.setBoardAccess(selected.id, { userId: member.userId, role: null });
          setMembers((await account.client!.boardMembers(selected.id)).members);
        })}>Убрать личный доступ</button>
      </li>)}</ul>
      <p>В списке — ваши контакты, ученики ваших групп и пользователи, которым вы уже открывали доски. Остальных можно добавить по коду.</p>
      <BoardLinkSettings key={selected.id} id={selected.id} href={openHref(selected.id)} />
    </section></BoardDialog>}
    {deleting && <BoardDialog title="Удалить доску?" busy={busy} close={() => setDeleting(null)}>
      <p>«{deleting.title}» исчезнет из списка{cloud ? " у всех участников. Ссылки на неё перестанут работать" : " в этом браузере"}. Самостоятельное восстановление пока недоступно.</p>
      {failed && <p role="alert">{message}</p>}
      <div className="board-actions"><button autoFocus disabled={busy} onClick={() => setDeleting(null)}>Отмена</button><button disabled={busy} onClick={() => void act(async () => {
        const id = deleting.id;
        if (cloud) await account.client!.deleteBoard(id); else new LocalBoards(localStorage).delete(id);
        setBoards((items) => items.filter((item) => item.id !== id)); setDeleting(null); setMessage("Доска удалена");
      })}>Удалить доску</button></div>
    </BoardDialog>}
  </div>;
}
