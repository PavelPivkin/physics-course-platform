import { useState } from "react";
import { boardTaskRegistry } from "../../data/boardTasks.ts";
import type { Group } from "../../types/social.ts";
import { plural, useLoad } from "../gamification/socialShared.tsx";
import { useAccount } from "../gamification/useAccount.ts";

const taskOptions = boardTaskRegistry.filter((task) => task.scene);

/** Доски группы: преподаватель создаёт, все участники открывают. Права выводятся из членства на сервере. */
export default function GroupBoards({ group, base }: { group: Group; base: string }) {
  const { account } = useAccount();
  const api = account.client!;
  const list = useLoad(() => api.groupBoards(group.id).then((result) => result.boards), 30_000);
  const [title, setTitle] = useState("");
  const [taskId, setTaskId] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const isTeacher = group.role === "teacher";
  const boards = list.data ?? [];
  const openHref = (id: string) => `${base}canvas/?board=${encodeURIComponent(id)}`;

  const create = async () => {
    setBusy(true);
    setProblem("");
    try {
      const board = await api.createBoard(taskId ? { taskId, groupId: group.id } : { title: title.trim() || "Доска группы", groupId: group.id });
      window.location.assign(openHref(board.id));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось создать доску");
      setBusy(false);
    }
  };

  return (
    <section className="social-card" aria-label="Доски группы">
      <div className="social-card-head">
        <h2>Доски группы</h2>
        {boards.length > 0 && <span className="social-chip">{boards.length} {plural(boards.length, "доска", "доски", "досок")}</span>}
      </div>
      <p className="social-lead">
        {isTeacher
          ? "Ученики группы открывают эти доски сразу, отдельно делиться доступом не нужно. Исключённый из группы ученик теряет доступ автоматически."
          : "Доски, которые преподаватель подготовил для группы. Открывайте их на уроке или дома."}
      </p>
      {isTeacher && !group.archived && (
        <form className="invite-add" onSubmit={(event) => { event.preventDefault(); void create(); }}>
          <label>
            <span>Задача для доски</span>
            <select value={taskId} onChange={(event) => setTaskId(event.target.value)}>
              <option value="">Пустая доска</option>
              {taskOptions.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
            </select>
          </label>
          {!taskId && (
            <label>
              <span>Название доски</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} placeholder="Например, разбор домашней работы" />
            </label>
          )}
          <button className="primary-button" type="submit" disabled={busy}>Новая доска для группы</button>
        </form>
      )}
      {problem && <p className="room-error" role="alert">{problem}</p>}
      {list.loading && <p className="social-empty" role="status">Загружаем доски…</p>}
      {list.error && <p className="room-error" role="alert">{list.error}</p>}
      {!list.loading && !boards.length && !list.error && (
        <p className="social-empty">{isTeacher ? "Досок группы пока нет. Создайте первую выше." : "Преподаватель ещё не добавил досок."}</p>
      )}
      {boards.length > 0 && (
        <ul className="friend-list">
          {boards.map((board) => (
            <li key={board.id} className="group-board-row">
              <div className="friend-main">
                <strong className="friend-name">{board.title}</strong>
                <p className="friend-meta">
                  <span>{board.own ? "Создана вами" : `Автор: ${board.ownerName}`}</span>
                  <span>Обновлена {new Date(board.updatedAt).toLocaleDateString("ru")}</span>
                </p>
              </div>
              <a className="secondary-button" href={openHref(board.id)}>Открыть</a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
