import { useEffect, useState } from "react";
import { getAccount } from "../../lib/gamification/account.ts";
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
  return <section className="board-access"><h3>Все, у кого есть ссылка</h3>
    <p>Только после входа в аккаунт. Отключение или замена ссылки отменяет выданный по ней доступ, но сохраняет личный доступ и доступ через группу.</p>
    <label>Права по ссылке<select disabled={!link || busy} value={link?.role ?? "closed"} onChange={(e) => void save(e.target.value === "closed" ? null : e.target.value as "viewer" | "editor")}>
      <option value="closed">Доступ закрыт</option><option value="viewer">Просмотр</option><option value="editor">Редактирование</option>
    </select></label>
    {link?.token && <><input aria-label="Ссылка с доступом" readOnly value={url.href} onFocus={(e) => e.target.select()} />
      <div className="board-actions"><button disabled={busy} onClick={() => void navigator.clipboard.writeText(url.href).then(() => setMessage("Ссылка скопирована")).catch(() => setMessage("Выделите и скопируйте ссылку из поля выше"))}>Копировать ссылку</button>
      <button disabled={busy} onClick={() => setReplace(true)}>Заменить ссылку</button></div></>}
    {replace && <div><p>Старая ссылка и выданный по ней доступ перестанут действовать.</p><button disabled={busy} onClick={() => void save(link!.role, true)}>Подтвердить замену</button> <button disabled={busy} onClick={() => setReplace(false)}>Отмена</button></div>}
    <p role="status">{message}</p>
  </section>;
}
