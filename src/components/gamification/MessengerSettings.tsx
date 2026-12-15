import { useEffect, useState } from "react";
import type { MessengerChannel } from "../../types/social.ts";
import { duelsEnabled } from "../../lib/gamification/features.ts";
import { useAccount } from "./useAccount.ts";

const ICONS_BASE = `${import.meta.env.BASE_URL.replace(/\/?$/, "/")}icons/messengers`;

/** Знаки из официальной айдентики: MAX — go.max.ru/brandbook, Telegram — telegram.org/tour/screenshots. */
const CHANNELS: Array<{ id: MessengerChannel; label: string }> = [
  { id: "max", label: "MAX" },
  { id: "telegram", label: "Telegram" },
];

/** Heroicons 24 outline, Link Slash. */
function UnlinkIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="size-5" aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M13.181 8.68a4.503 4.503 0 0 1 1.903 6.405m-9.768-2.782L3.56 14.06a4.5 4.5 0 0 0 6.364 6.365l3.129-3.129m5.614-5.615 1.757-1.757a4.5 4.5 0 0 0-6.364-6.365l-4.5 4.5c-.258.26-.479.541-.661.84m1.903 6.405a4.495 4.495 0 0 1-1.242-.88 4.483 4.483 0 0 1-1.062-1.683m6.587 2.345 5.907 5.907m-5.907-5.907L8.898 8.898M2.991 2.99 8.898 8.9"
      />
    </svg>
  );
}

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
  const linkedCount = CHANNELS.filter((item) => me.linked[item.id]).length;

  return (
    <section className="messenger-settings" aria-label="Мессенджеры">
      <h3>Мессенджеры</h3>
      <p className="profile-note">Напоминания приходят в MAX. Telegram — второй способ входа: через него тоже можно открыть тот же аккаунт.</p>

      <ul className="list">
        {CHANNELS.map((item) => {
          const linked = me.linked[item.id];
          const isTarget = me.notifyChannel === item.id;
          return (
            <li key={item.id} className="list-row">
              <div className="messenger-brand">
                <img src={`${ICONS_BASE}/${item.id}.svg`} alt="" width={24} height={24} draggable={false} />
                <strong>{item.label}</strong>
              </div>
              <div className="messenger-info">
                {!linked && <span className="social-chip">Не привязан</span>}
                {item.id === "max" && isTarget && <span className="social-chip is-notify">Напоминания</span>}
                {item.id === "telegram" && linked && <span className="social-chip">Без напоминаний</span>}
              </div>
              <div className="list-col-grow messenger-actions">
                {item.id === "max" && linked && !isTarget && (
                  <button className="btn btn-outline btn-sm btn-quiet" type="button" onClick={() => void account.setNotifyChannel("max")}>Присылать сюда</button>
                )}
                {!linked && me.bots[item.id] && (
                  <button className="primary-button" type="button" disabled={Boolean(state.link)} onClick={() => void account.beginLink(item.id)}>Привязать</button>
                )}
                {!linked && !me.bots[item.id] && <span className="messenger-muted">Бот не настроен</span>}
                {linked && linkedCount > 1 && (
                  <button
                    className="btn btn-circle btn-outline btn-error btn-sm"
                    type="button"
                    aria-label={`Отвязать ${item.label}`}
                    title={`Отвязать ${item.label}`}
                    onClick={() => {
                      if (window.confirm(`Отвязать ${item.label}? Входить через него больше не получится, пока вы не привяжете его снова.`)) void account.unlinkMessenger(item.id);
                    }}
                  >
                    <UnlinkIcon />
                  </button>
                )}
              </div>
            </li>
          );
        })}
        <li className="list-row">
          <label className="account-toggle list-col-grow">
            <span className="toggle toggle-primary">
              <input
                type="checkbox"
                checked={me.notifyEnabled}
                onChange={(event) => void account.updateNotifications(event.target.checked)}
              />
            </span>
            <span>Присылать напоминания в MAX о серии, домашних работах{duelsEnabled() ? " и вызовы на дуэль" : ""}</span>
          </label>
        </li>
      </ul>

      {state.link && <LinkWaiting />}
    </section>
  );
}
