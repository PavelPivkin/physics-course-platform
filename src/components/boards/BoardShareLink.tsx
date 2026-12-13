import { useEffect, useState } from "react";

/** Обычная ссылка остаётся доступной, даже если буфер обмена запрещён браузером. */
export default function BoardShareLink({ href, disabled = false }: { href: string; disabled?: boolean }) {
  const [message, setMessage] = useState("");
  useEffect(() => setMessage(""), [href]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(href);
      setMessage("Ссылка скопирована");
    } catch {
      setMessage("Не удалось скопировать. Скопируйте адрес через меню ссылки «Открыть доску».");
    }
  }

  return <div className="board-share-link">
    <div className="board-actions">
      <a className="link link-hover" href={href}>Открыть доску</a>
      <button className="btn btn-outline btn-quiet" type="button" disabled={disabled} onClick={() => void copy()}>Скопировать ссылку</button>
    </div>
    {message && <p className="boards-muted" role="status">{message}</p>}
  </div>;
}
