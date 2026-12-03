import { useState } from "react";
import type { Group } from "../../types/social.ts";
import { useAccount } from "../gamification/useAccount.ts";

/** Ссылка-приглашение: открыть или закрыть вступление, скопировать, заменить ссылку. */
export default function InviteControls({ group, base, onChanged }: { group: Group; base: string; onChanged: () => Promise<void> }) {
  const { account } = useAccount();
  const api = account.client!;
  const invite = group.invite!;
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [problem, setProblem] = useState("");
  const link = `${window.location.origin}${base}join/?c=${encodeURIComponent(invite.token)}`;

  const change = async (patch: { enabled?: boolean; regenerate?: boolean }) => {
    setBusy(true);
    setProblem("");
    try {
      await api.setGroupInvite(group.id, patch);
      await onChanged();
      setConfirmRegenerate(false);
      setCopied(false);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось изменить приглашение");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setProblem("Скопируйте ссылку вручную: выделите её в поле.");
    }
  };

  return (
    <section className="social-card" aria-label="Приглашение в группу">
      <div className="social-card-head">
        <h2>Приглашение</h2>
        <span className={`social-chip${invite.enabled ? " is-good" : ""}`}>{invite.enabled ? "Вступление открыто" : "Вступление закрыто"}</span>
      </div>
      {group.archived ? (
        <p className="social-lead">Группа в архиве, вступление закрыто. Верните группу из архива, чтобы снова приглашать учеников.</p>
      ) : (
        <>
          <p className="social-lead">
            Отправьте ссылку ученикам в MAX или Telegram. Ученик войдёт через бота, увидит название группы и ваше имя и сам подтвердит вступление.
          </p>
          <div className="invite-url">
            <input type="text" readOnly value={link} aria-label="Ссылка-приглашение" onFocus={(event) => event.currentTarget.select()} />
            <button className="secondary-button" type="button" disabled={!invite.enabled} onClick={() => void copy()}>{copied ? "Скопировано" : "Копировать"}</button>
          </div>
          <div className="member-actions">
            <button className="secondary-button" type="button" disabled={busy} onClick={() => void change({ enabled: !invite.enabled })}>
              {invite.enabled ? "Закрыть вступление" : "Открыть вступление"}
            </button>
            {!confirmRegenerate && (
              <button className="secondary-button" type="button" disabled={busy} onClick={() => setConfirmRegenerate(true)}>Заменить ссылку</button>
            )}
          </div>
          {confirmRegenerate && (
            <div className="member-edit">
              <p className="social-hint">Старая ссылка перестанет работать. Ученики, которые уже в группе, останутся.</p>
              <div className="member-actions">
                <button className="primary-button" type="button" disabled={busy} onClick={() => void change({ regenerate: true })}>Заменить</button>
                <button className="secondary-button" type="button" disabled={busy} onClick={() => setConfirmRegenerate(false)}>Отмена</button>
              </div>
            </div>
          )}
        </>
      )}
      {problem && <p className="room-error" role="alert">{problem}</p>}
    </section>
  );
}
