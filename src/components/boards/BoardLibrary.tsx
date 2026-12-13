import { useEffect, useState } from "react";
import { getAccount } from "../../lib/gamification/account.ts";
import { LocalBoards } from "../../lib/boards/local.ts";
import { boardFilters, boardLibraryView, type BoardFilter, type BoardSort } from "../../lib/boards/library.ts";
import type { BoardContact, BoardMember, BoardSummary } from "../../types/boards.ts";
import BoardDialog from "./BoardDialog.tsx";
import BoardLinkSettings from "./BoardLinkSettings.tsx";
import BoardShareLink from "./BoardShareLink.tsx";
import { isTeachingRole } from "../../lib/account/roles.ts";
import { IconPencil, IconPlus, IconSearch } from "../tasks/icons.tsx";
import type { Group } from "../../types/social.ts";

export default function BoardLibrary({ base }: { base: string }) {
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<BoardSort>("updated");
  const [filter, setFilter] = useState<BoardFilter>("all");
  const [message, setMessage] = useState("");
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
      setReady(false); setCreating(false); setGroupId(""); setSelected(null); setDeleting(null); setMembers([]); setBoards([]); setGroups([]); setContacts([]); setPerson(""); setCode("");
      setFailed(false); setMessage("");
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
        setMessage("");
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
    if (busy) return;
    setBusy(true); setFailed(false); setMessage("");
    try { await work(); } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : "Не удалось выполнить действие"); }
    finally { setBusy(false); }
  }
  const isTeacher = isTeachingRole(account.getState().me?.role);
  const teachingGroups = groups.filter((group) => group.role === "teacher" && !group.archived);
  const groupTitle = (id?: string | null) => (id ? groups.find((group) => group.id === id)?.title : undefined);
  const openHref = (id: string) => `${base}canvas/?board=${encodeURIComponent(id)}`;
  const { hasFilters, activeFilter, visibleBoards } = boardLibraryView(boards, filter, { query, sort });
  const startCreate = () => { setTitle(""); setGroupId(""); setMessage(""); setFailed(false); setCreating(true); };
  return <div className="board-library">
    <header className="boards-heading">
      <div>
        <p className="eyebrow">Рабочее пространство</p>
        <h1>Мои доски</h1>
        <p className="boards-lead">Схемы, решения и записи — продолжайте с того места, где остановились.</p>
      </div>
      <button className="btn btn-primary" type="button" disabled={!ready || busy} onClick={startCreate}>
        <IconPlus className="size-5" />Новая доска
      </button>
    </header>

    {ready && !cloud && <aside className="boards-storage" aria-label="Хранение гостевых досок">
      <div><p>Доски хранятся в этом браузере</p><p className="boards-muted">Войдите, чтобы создавать доски в аккаунте и открывать доступ участникам.</p></div>
      <a className="btn btn-outline btn-quiet" href={`${base}profile/`}>Войти в аккаунт</a>
    </aside>}
    {!selected && !deleting && !creating && message && <div className={`alert ${failed ? "alert-error alert-soft" : "alert-soft"}`} role={failed ? "alert" : "status"}>
      <span>{message}</span>
      {failed && <button className="btn" type="button" onClick={() => location.reload()}>Повторить загрузку</button>}
    </div>}
    {!ready && !failed && <div className="boards-loading" role="status"><span className="loading loading-spinner loading-sm" aria-hidden="true" />Загружаем доски…</div>}

    {ready && <section className="boards-workspace" aria-labelledby="boards-list-heading">
      <div className="boards-section-heading">
        <h2 id="boards-list-heading">Сохранённые доски <span className="badge badge-ghost">{boards.length}</span></h2>
        <p className="boards-muted">{cloud ? "Ваши доски и те, которыми с вами поделились" : "Схемы и записи сохраняются автоматически"}</p>
      </div>
      {boards.length > 0 && <div className="boards-toolbar">
        <label className="input w-full min-w-0">
          <IconSearch className="size-5 shrink-0" />
          <input type="search" value={query} aria-label="Поиск доски по названию" placeholder="Найти доску по названию" onChange={(event) => setQuery(event.target.value)} />
        </label>
        <label className="boards-sort"><span className="sr-only">Порядок досок</span><select className="select w-full" value={sort} onChange={(event) => setSort(event.target.value as BoardSort)}>
          <option value="updated">Сначала недавние</option><option value="title">По названию</option>
        </select></label>
        {hasFilters && <div className="join boards-filter" role="group" aria-label="Какие доски показать">
          {boardFilters.map(({ value, label }) => <button key={value} className={`btn join-item${activeFilter === value ? " btn-active" : ""}`} type="button" aria-pressed={activeFilter === value} aria-controls="boards-list" onClick={() => setFilter(value)}>{label}</button>)}
        </div>}
        {query.trim() && <p className="boards-search-count boards-muted" role="status">Найдено: {visibleBoards.length}</p>}
      </div>}
      {boards.length === 0 && <div className="boards-empty">
        <IconPencil className="size-10 text-info" />
        <h3>Место для первого решения</h3>
        <p>Создайте доску для своих схем и записей. Или выберите задачу в банке и откройте её на доске.</p>
        <a className="btn btn-outline btn-quiet" href={`${base}tasks/`}>Выбрать задачу</a>
      </div>}
      {boards.length > 0 && visibleBoards.length === 0 && <div className="boards-empty">
        <IconSearch className="size-8 text-info" />
        <h3>Доска не найдена</h3><p>Попробуйте другое название или покажите все доски.</p>
        <button className="btn" type="button" onClick={() => { setQuery(""); setFilter("all"); }}>Сбросить поиск и фильтр</button>
      </div>}
      <ul className="list boards-list" id="boards-list">{visibleBoards.map((board) => <li className="list-row saved-board" key={board.id}>
        <div className="board-description list-col-grow">
          <h3><a href={openHref(board.id)}>{board.title}</a></h3>
          <div className="board-meta">
            <span className="badge badge-outline">{board.role === "owner" ? "Моя доска" : board.role === "editor" ? "Редактирование" : "Только просмотр"}</span>
            {groupTitle(board.groupId) && <span>Группа «{groupTitle(board.groupId)}»</span>}
            <span>Изменена <time dateTime={board.updatedAt}>{new Date(board.updatedAt).toLocaleDateString("ru", { day: "numeric", month: "short", year: "numeric" })}</time></span>
          </div>
        </div>
        <div className="board-actions">
          <a className="btn btn-outline btn-quiet" href={openHref(board.id)} aria-label={`Открыть доску «${board.title}»`}>Открыть</a>
          {cloud && board.role === "owner" && <button className="btn btn-ghost" type="button" disabled={busy} aria-label={`Настроить доступ к доске «${board.title}»`} onClick={() => void act(async () => {
            const result = await account.client!.boardMembers(board.id); setSelected(board); setGroupDraft(null); setMembers(result.members); setPerson(""); setCode("");
          })}>Доступ</button>}
          {board.role === "owner" && <button className="btn btn-ghost text-error" type="button" disabled={busy} aria-label={`Удалить доску «${board.title}»`} onClick={() => { setDeleting(board); setMessage(""); setFailed(false); }}>Удалить</button>}
        </div>
      </li>)}</ul>
    </section>}

    <aside className="boards-session">
      <div><h2>Разобрать вместе</h2><p className="boards-muted">На сохранённой доске включите «Работать вдвоём». Для отдельного разбора можно открыть временную комнату.</p></div>
      <a className="btn btn-outline btn-quiet" href={`${base}canvas/?live=1`}>Временная комната</a>
    </aside>

    {creating && <BoardDialog title="Новая доска" busy={busy} close={() => setCreating(false)}>
      <p className="boards-muted">Дайте доске название, чтобы легко найти её после урока.</p>
      <form className="boards-create-form" onSubmit={(event) => { event.preventDefault(); if (!ready) return; void act(async () => {
        const board = cloud ? await account.client!.createBoard({ title: title.trim() || "Моя доска", ...(groupId ? { groupId } : {}) }) : new LocalBoards(localStorage).create({ title });
        location.assign(openHref(board.id));
      }); }}>
        <fieldset className="fieldset" disabled={busy}>
          <label htmlFor="new-board-title">Название доски</label>
          <input id="new-board-title" className="input w-full" autoFocus value={title} maxLength={160} placeholder="Например, силы и движение" onChange={(event) => setTitle(event.target.value)} aria-describedby="new-board-hint" />
          <p id="new-board-hint" className="boards-muted">Можно оставить пустым — назовём «Моя доска».</p>
          {cloud && teachingGroups.length > 0 && <label className="boards-field">Для кого доска<select className="select w-full" value={groupId} onChange={(event) => setGroupId(event.target.value)}>
            <option value="">Только для меня</option>{teachingGroups.map((group) => <option key={group.id} value={group.id}>Группа «{group.title}»</option>)}
          </select></label>}
        </fieldset>
        <p className="boards-muted">{cloud ? groupId ? "Участники группы смогут редактировать доску." : "Доступ другим участникам можно открыть позже." : "Эта доска будет доступна только в этом браузере."}</p>
        {failed && <p className="alert alert-error alert-soft" role="alert">{message}</p>}
        <div className="modal-action"><button className="btn btn-ghost" type="button" disabled={busy} onClick={() => setCreating(false)}>Отмена</button><button className="btn btn-primary" disabled={!ready || busy}>{busy && <span className="loading loading-spinner loading-xs" aria-hidden="true" />}{busy ? "Создаём…" : "Создать доску"}</button></div>
      </form>
    </BoardDialog>}
    {selected && <BoardDialog title="Доступ к доске" wide busy={busy} close={() => setSelected(null)}>
      <div className="board-access" aria-label="Доступ к доске">
        <div className="board-access-intro">
          <p className="board-access-name">{selected.title}</p>
          <p className="boards-muted">Вы — владелец. Только вы можете управлять доступом.</p>
        </div>
        {message && <p className={`alert alert-soft${failed ? " alert-error" : ""}`} role={failed ? "alert" : "status"}>{message}</p>}

        <section className="board-access-section" aria-labelledby="board-personal-link-heading">
          <h3 id="board-personal-link-heading">Ссылка для участников</h3>
          <p className="boards-muted">Для тех, кому уже открыт доступ к доске.</p>
          <BoardShareLink href={new URL(openHref(selected.id), location.origin).href} />
        </section>

        <section className="board-access-section" aria-labelledby="board-invite-heading">
          <h3 id="board-invite-heading">Добавить участника</h3>
          <form className="board-invite-form" onSubmit={(event) => { event.preventDefault(); void act(async () => {
            await account.client!.setBoardAccess(selected.id, { ...(person ? { userId: person } : { friendCode: code.trim() }), role });
            setMembers((await account.client!.boardMembers(selected.id)).members); setCode(""); setMessage("Доступ сохранён");
          }); }}>
            <label className="boards-field board-invite-person">Участник<select className="select w-full" disabled={busy} value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Указать код пользователя</option>{contacts.map((contact) => <option key={contact.userId} value={contact.userId}>{contact.displayName}</option>)}
            </select></label>
            {!person && <label className="boards-field">Код из профиля<input className="input w-full" disabled={busy} required value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} /></label>}
            <label className="boards-field">Права<select className="select w-full" disabled={busy} value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
              <option value="viewer">Просмотр</option><option value="editor">Редактирование</option>
            </select></label>
            <div className="board-invite-submit"><button className="btn" disabled={busy || (!person && !code.trim())}>Предоставить доступ</button></div>
          </form>
        </section>

        <section className="board-access-section" aria-labelledby="board-members-heading">
          <h3 id="board-members-heading">Личный доступ <span className="badge badge-ghost">{members.length}</span></h3>
          {members.length === 0 ? <p className="boards-muted">Личный доступ пока никому не выдан.</p> : <>
            <ul className="list board-members">{members.map((member) => <li className="list-row" key={member.userId}>
              <div className="board-member-info"><span>{member.displayName}</span><span className="boards-muted">{member.role === "editor" ? "Редактирование" : "Просмотр"}</span></div>
              <div className="board-actions">
                <button className="btn btn-ghost" disabled={busy} aria-label={`Изменить права: ${member.displayName}`} onClick={() => void act(async () => {
                  await account.client!.setBoardAccess(selected.id, { userId: member.userId, role: member.role === "editor" ? "viewer" : "editor" });
                  setMembers((await account.client!.boardMembers(selected.id)).members);
                })}>Изменить права</button>
                <button className="btn btn-ghost text-error" disabled={busy} aria-label={`Убрать личный доступ: ${member.displayName}`} onClick={() => void act(async () => {
                  await account.client!.setBoardAccess(selected.id, { userId: member.userId, role: null });
                  setMembers((await account.client!.boardMembers(selected.id)).members);
                })}>Убрать доступ</button>
              </div>
            </li>)}</ul>
            <p className="boards-muted">Отзыв личного доступа не отменяет доступ через группу или действующую ссылку.</p>
          </>}
        </section>

        {isTeacher && <section className="board-access-section" aria-labelledby="board-group-heading">
          <h3 id="board-group-heading">Группы</h3>
          {(teachingGroups.length > 0 || selected.groupId) ? <>
            <form className="boards-form" onSubmit={(event) => { event.preventDefault(); void act(async () => {
              const next = groupDraft === null ? selected.groupId ?? "" : groupDraft;
              const result = await account.client!.setBoardGroup(selected.id, next || null);
              setBoards((items) => items.map((item) => item.id === selected.id ? { ...item, groupId: result.groupId } : item));
              setSelected({ ...selected, groupId: result.groupId }); setGroupDraft(null);
              setMessage(result.groupId ? "Доска доступна участникам группы" : "Доступ группы отключён. Личный доступ и доступ по ссылке сохранены.");
            }); }}>
              <label>Учебная группа<select className="select w-full" disabled={busy} value={groupDraft === null ? selected.groupId ?? "" : groupDraft} onChange={(e) => setGroupDraft(e.target.value)}>
                <option value="">Без группы</option>
                {groups.filter((group) => group.role === "teacher" && (!group.archived || group.id === selected.groupId)).map((group) => <option key={group.id} value={group.id}>Группа «{group.title}»</option>)}
              </select></label>
              <button className="btn" disabled={busy || groupDraft === null}>Сохранить группу</button>
            </form>
            <p className="boards-muted">Участники выбранной активной группы могут редактировать доску.</p>
          </> : <p className="boards-muted">Пока нет доступных групп. <a className="link" href={`${base}groups/`}>Перейти к группам</a></p>}
        </section>}

        <BoardLinkSettings key={selected.id} id={selected.id} href={openHref(selected.id)} />
      </div>
    </BoardDialog>}
    {deleting && <BoardDialog title="Удалить доску?" busy={busy} close={() => setDeleting(null)}>
      <p>«{deleting.title}» исчезнет из списка{cloud ? " у всех участников. Ссылки на неё перестанут работать" : " в этом браузере"}. Самостоятельное восстановление пока недоступно.</p>
      {failed && <p className="alert alert-error alert-soft" role="alert">{message}</p>}
      <div className="modal-action"><button className="btn" autoFocus disabled={busy} onClick={() => setDeleting(null)}>Отмена</button><button className="btn btn-error text-base-100" disabled={busy} onClick={() => void act(async () => {
        const id = deleting.id;
        if (cloud) await account.client!.deleteBoard(id); else new LocalBoards(localStorage).delete(id);
        setBoards((items) => items.filter((item) => item.id !== id)); setDeleting(null); setMessage("Доска удалена");
      })}>Удалить доску</button></div>
    </BoardDialog>}
  </div>;
}
