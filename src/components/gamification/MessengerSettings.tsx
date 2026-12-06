import { useEffect, useState } from "react";
import type { MessengerChannel } from "../../types/social.ts";
import { useAccount } from "./useAccount.ts";

const CHANNELS: Array<{ id: MessengerChannel; label: string }> = [
  { id: "max", label: "MAX" },
  { id: "telegram", label: "Telegram" },
];

function secondsUntil(iso: string): number {
  return Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
}

/** Ожидание «Запустить» в боте при привязке: настоящая ссылка (браузер не блокирует) и отсчёт. */
function LinkWaiting() {
  const { account, state } = useAccount();
  const link = state.link!;
  const label = CHANNELS.find((item) => item.id === link.channel)!.label;
  const [left, setLeft] = useState(() => secondsUntil(link.expiresAt));

  useEffect(() => {
    const timer = window.setInterval(() => setLeft(secondsUntil(link.expiresAt)), 1000);
    return () => window.clearInterval(timer);
  }, [link.expiresAt]);

  if (link.state === "failed") {
    return (
      <div className="messenger-wait">
        <p className="room-error" role="alert">{link.message}</p>
        <div className="account-actions">
          <button className="primary-button" type="button" onClick={() => void account.beginLink(link.channel)}>Попробовать снова</button>
          <button className="secondary-button" type="button" onClick={() => account.cancelLink()}>Закрыть</button>
        </div>
      </div>
    );
  }

  return (
    <div className="messenger-wait">
      <p>
        <strong>Откройте {label} и нажмите «Запустить».</strong> Ссылка одноразовая, осталось {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}.
      </p>
      <div className="account-actions">
        {link.url && <a className="primary-button" href={link.url} target="_blank" rel="noreferrer noopener">Открыть {label}</a>}
        <button className="secondary-button" type="button" onClick={() => account.cancelLink()}>Отмена</button>
      </div>
      <p className="account-wait" role="status">Ждём подтверждения в боте…</p>
    </div>
  );
}

/** Привязанные мессенджеры и выбор, куда приходят напоминания и вызовы на дуэль. */
export function MessengerSettings() {
  const { account, state } = useAccount();
  const me = state.me!;
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const linkedCount = CHANNELS.filter((item) => me.linked[item.id]).length;

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    setTestResult(await account.sendNotifyTest());
    setTesting(false);
  };

  return (
    <section className="messenger-settings" aria-label="Мессенджеры">
      <h3>Мессенджеры</h3>
      <p className="profile-note">Привяжите оба: тогда можно входить любым из них, а напоминания и вызовы на дуэль приходить туда, где вам удобнее.</p>

      <ul className="list">
        {CHANNELS.map((item) => {
          const linked = me.linked[item.id];
          const isTarget = me.notifyChannel === item.id;
          return (
            <li key={item.id} className="list-row">
              <div className="list-col-grow messenger-info">
                <strong>{item.label}</strong>
                <span className={`social-chip${linked ? " is-good" : ""}`}>{linked ? "Привязан" : "Не привязан"}</span>
                {isTarget && <span className="social-chip is-pair">Сюда приходят уведомления</span>}
              </div>
              <div className="messenger-actions">
                {linked && !isTarget && (
                  <button className="secondary-button" type="button" onClick={() => void account.setNotifyChannel(item.id)}>Присылать сюда</button>
                )}
                {!linked && me.bots[item.id] && (
                  <button className="primary-button" type="button" disabled={Boolean(state.link)} onClick={() => void account.beginLink(item.id)}>Привязать</button>
                )}
                {!linked && !me.bots[item.id] && <span className="messenger-muted">Бот не настроен</span>}
                {linked && linkedCount > 1 && (
                  <button
                    className="link-button"
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Отвязать ${item.label}? Входить через него больше не получится, пока вы не привяжете его снова.`)) void account.unlinkMessenger(item.id);
                    }}
                  >
                    Отвязать
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {state.link && <LinkWaiting />}

      <label className="account-toggle">
        <span className="toggle toggle-primary">
          <input
            type="checkbox"
            checked={me.notifyEnabled}
            onChange={(event) => void account.updateNotifications(event.target.checked)}
          />
        </span>
        <span>Присылать напоминания о серии, домашних работах и вызовы на дуэль</span>
      </label>

      <div className="messenger-test">
        <button className="secondary-button" type="button" disabled={testing || !me.notifyChannel} onClick={() => void runTest()}>
          {testing ? "Отправляем…" : "Отправить проверочное сообщение"}
        </button>
        {testResult && <p className={testResult.ok ? "social-notice" : "room-error"} role={testResult.ok ? "status" : "alert"}>{testResult.message}</p>}
      </div>
    </section>
  );
}
