import { useState } from "react";
import type { Group, GroupKind } from "../../types/social.ts";
import { groupKindLabel } from "../../lib/groups/groupUtils.ts";
import { useAccount } from "../gamification/useAccount.ts";
import InviteControls from "./InviteControls.tsx";

export function KindSwitch({ value, onChange }: { value: GroupKind; onChange: (kind: GroupKind) => void }) {
  return (
    <div className="mode-switch" role="group" aria-label="Тип группы">
      {(["class", "cohort"] as const).map((kind) => (
        <button key={kind} type="button" className={value === kind ? "is-active" : ""} aria-pressed={value === kind} onClick={() => onChange(kind)}>
          {groupKindLabel(kind)}
        </button>
      ))}
    </div>
  );
}

/** Название, тип, приглашение и архив группы. */
export default function GroupSettings({ group, base, onChanged }: { group: Group; base: string; onChanged: () => Promise<void> }) {
  const { account } = useAccount();
  const api = account.client!;
  const [title, setTitle] = useState(group.title);
  const [kind, setKind] = useState<GroupKind>(group.kind);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [confirmArchive, setConfirmArchive] = useState(false);
  const dirty = title.trim() !== group.title || kind !== group.kind;

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setNotice("");
    setProblem("");
    try {
      await work();
      await onChanged();
      setNotice(done);
      setConfirmArchive(false);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Не удалось сохранить");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="social-card" aria-label="Настройки группы">
        <h2>Настройки</h2>
        <form className="invite-add" onSubmit={(event) => { event.preventDefault(); void run(() => api.updateGroup(group.id, { title: title.trim(), kind }), "Сохранено."); }}>
          <label>
            <span>Название</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} required />
          </label>
          <KindSwitch value={kind} onChange={setKind} />
          <button className="primary-button" type="submit" disabled={busy || !dirty || !title.trim()}>Сохранить</button>
        </form>
        {notice && <p className="social-notice" role="status">{notice}</p>}
        {problem && <p className="room-error" role="alert">{problem}</p>}
      </section>

      <InviteControls group={group} base={base} onChanged={onChanged} />

      <section className="social-card" aria-label="Архив группы">
        <h2>{group.archived ? "Группа в архиве" : "Архив"}</h2>
        {group.archived ? (
          <>
            <p className="social-lead">Ученики не видят группу и её доски. Состав и подписи сохранены.</p>
            <button className="secondary-button" type="button" disabled={busy} onClick={() => void run(() => api.updateGroup(group.id, { archived: false }), "Группа возвращена.")}>Вернуть из архива</button>
          </>
        ) : (
          <>
            <p className="social-lead">Когда группа закончила занятия, её можно убрать в архив. Ссылка-приглашение закроется, ученики перестанут видеть группу и её доски. Состав и подписи сохранятся.</p>
            {!confirmArchive ? (
              <button className="secondary-button" type="button" onClick={() => setConfirmArchive(true)}>Убрать в архив</button>
            ) : (
              <div className="member-actions">
                <button className="primary-button" type="button" disabled={busy} onClick={() => void run(() => api.updateGroup(group.id, { archived: true }), "Группа в архиве.")}>Убрать в архив</button>
                <button className="secondary-button" type="button" disabled={busy} onClick={() => setConfirmArchive(false)}>Отмена</button>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
