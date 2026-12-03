import { useEffect, useState } from "react";
import { getAccount } from "../../lib/gamification/account.ts";
import { LocalBoards } from "../../lib/boards/local.ts";
import type { BoardMember, BoardSummary } from "../../types/boards.ts";

export default function BoardLibrary({ base }: { base: string }) {
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [message, setMessage] = useState("Загружаем доски…");
  const [cloud, setCloud] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [selected, setSelected] = useState<BoardSummary | null>(null);
  const [members, setMembers] = useState<BoardMember[]>([]);
  const [code, setCode] = useState("");
  const [role, setRole] = useState<"viewer" | "editor">("viewer");
  const account = getAccount();
  useEffect(() => {
    let generation = 0;
    async function load() {
      const current = ++generation;
      setReady(false); setSelected(null); setMembers([]); setBoards([]);
      const state = account.getState();
      if (state.status === "connecting") return;
      if (state.status === "offline") { setMessage("Сервер недоступен. Обновите страницу после подключения."); return; }
      try {
        const online = Boolean(state.me);
        const next = online ? (await account.client!.boards()).boards : new LocalBoards(localStorage).list();
        if (current !== generation) return;
        setBoards(next); setCloud(online); setReady(true);
        setMessage(online ? "Ваши доски и доски, которыми с вами поделились." : "Гостевые доски сохраняются в этом браузере. Для совместного доступа войдите в аккаунт.");
        const manage = new URLSearchParams(location.search).get("manage");
        const board = next.find((b) => b.id === manage && b.role === "owner");
        if (board && online) {
          const result = await account.client!.boardMembers(board.id);
          if (current !== generation) return;
          setSelected(board); setMembers(result.members);
        }
      } catch (error) { if (current === generation) setMessage(String(error instanceof Error ? error.message : error)); }
    }
    const unsubscribe = account.subscribe(() => void load());
    void account.init().then(load);
    return () => { generation++; unsubscribe(); };
  }, []);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    try { await work(); } catch (error) { setMessage(error instanceof Error ? error.message : "Не удалось выполнить действие"); }
    finally { setBusy(false); }
  }
  const openHref = (id: string) => `${base}canvas/?board=${encodeURIComponent(id)}`;
  return <div className="board-library">
    <p role="status">{message}</p>
    <form className="boards-form" onSubmit={(event) => { event.preventDefault(); void act(async () => {
      const board = cloud ? await account.client!.createBoard({ title }) : new LocalBoards(localStorage).create({ title });
      location.assign(openHref(board.id));
    }); }}>
      <label>Название новой доски<input value={title} maxLength={160} placeholder="Например, разбор домашней работы" onChange={(e) => setTitle(e.target.value)} /></label>
      <button className="primary-button" disabled={!ready || busy}>Создать доску</button>
    </form>
    {ready && boards.length === 0 && <p>Досок пока нет. Создайте свободную доску или откройте задачу из теории.</p>}
    <div className="boards-grid">{boards.map((board) => <article className="saved-board" key={board.id}>
      <h2>{board.title}</h2>
      <p>{board.role === "owner" ? "Моя доска" : board.role === "editor" ? "Доступно редактирование" : "Только просмотр"} · {new Date(board.updatedAt).toLocaleDateString("ru")}</p>
      <a className="secondary-button" href={openHref(board.id)}>Открыть</a>
      {cloud && board.role === "owner" && <button type="button" disabled={busy} onClick={() => void act(async () => {
        const result = await account.client!.boardMembers(board.id); setSelected(board); setMembers(result.members);
      })}>Настроить доступ</button>}
    </article>)}</div>
    {selected && <section className="board-access" aria-label="Доступ к доске">
      <h2>Доступ: {selected.title}</h2>
      <p>Вы — единственный владелец. Участники могут просматривать или редактировать доску; управлять доступом можете только вы.</p>
      <p>После выдачи доступа отправьте участнику ссылку. Одна ссылка без разрешения не открывает доску.</p>
      <input aria-label="Ссылка на доску" readOnly value={new URL(openHref(selected.id), location.origin).href} onFocus={(e) => e.target.select()} />
      <form className="boards-form" onSubmit={(event) => { event.preventDefault(); void act(async () => {
        await account.client!.setBoardAccess(selected.id, { friendCode: code, role });
        setMembers((await account.client!.boardMembers(selected.id)).members); setCode(""); setMessage("Доступ сохранён");
      }); }}>
        <label>Код пользователя из профиля<input required value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} /></label>
        <label>Права<select value={role} onChange={(e) => setRole(e.target.value as typeof role)}><option value="viewer">Просмотр</option><option value="editor">Редактирование</option></select></label>
        <button disabled={busy}>Предоставить доступ</button>
      </form>
      <ul>{members.map((member) => <li key={member.userId}>
        <span>{member.displayName} · {member.role === "editor" ? "Редактирование" : "Просмотр"}</span>
        <button disabled={busy} onClick={() => void act(async () => {
          await account.client!.setBoardAccess(selected.id, { userId: member.userId, role: member.role === "editor" ? "viewer" : "editor" });
          setMembers((await account.client!.boardMembers(selected.id)).members);
        })}>Изменить права</button>
        <button disabled={busy} onClick={() => void act(async () => {
          await account.client!.setBoardAccess(selected.id, { userId: member.userId, role: null });
          setMembers((await account.client!.boardMembers(selected.id)).members);
        })}>Закрыть доступ</button>
      </li>)}</ul>
    </section>}
  </div>;
}
