import { useEffect, useState } from "react";
import { getAccount } from "../../lib/gamification/account.ts";
import BoardShareLink from "./BoardShareLink.tsx";
import type { BoardLink } from "../../types/boards.ts";

export default function BoardLinkSettings({ id, href }: { id: string; href: string }) {
  const api = getAccount().client!;
  const [link, setLink] = useState<BoardLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [replace, setReplace] = useState(false);
  useEffect(() => { let active = true; api.boardLink(id).then((value) => { if (active) setLink(value); }).catch((error) => { if (active) setMessage(error.message); }); return () => { active = false; }; }, [id]);
  async function save(role: BoardLink["role"], regenerate = false) {
    setBusy(true); setMessage("");
    try { setLink(await api.setBoardLink(id, { role, regenerate })); setReplace(false); setMessage("Настройки ссылки сохранены"); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Не удалось сохранить"); }
    finally { setBusy(false); }
  }
  const url = new URL(href, location.origin); if (link?.token) url.hash = new URLSearchParams({ access: link.token }).toString();
  return <section className="board-access-section" aria-labelledby="board-link-access-heading">
    <h3 id="board-link-access-heading">Доступ по ссылке</h3>
    <p className="boards-muted">Откройте доступ всем, у кого есть ссылка. Для входа на доску нужен аккаунт.</p>
    <label className="boards-field">Права по ссылке<select className="select w-full" disabled={!link || busy} value={link?.role ?? "closed"} onChange={(e) => void save(e.target.value === "closed" ? null : e.target.value as "viewer" | "editor")}>
      <option value="closed">Доступ закрыт</option><option value="viewer">Просмотр</option><option value="editor">Редактирование</option>
    </select></label>
    {link?.token && <>
      <BoardShareLink href={url.href} disabled={busy} />
      <div className="board-actions"><button className="btn btn-ghost" disabled={busy} onClick={() => setReplace(true)}>Заменить ссылку</button></div>
    </>}
    <p className="boards-muted">Отключение или замена ссылки отменяет доступ по ней. Личный доступ и доступ через группу сохраняются.</p>
    {replace && <div className="board-link-confirm">
      <p>Старая ссылка и выданный по ней доступ перестанут действовать.</p>
      <div className="board-actions"><button className="btn" disabled={busy} onClick={() => void save(link!.role, true)}>Подтвердить замену</button><button className="btn btn-ghost" disabled={busy} onClick={() => setReplace(false)}>Отмена</button></div>
    </div>}
    {message && <p className="alert alert-soft" role="status">{message}</p>}
  </section>;
}
