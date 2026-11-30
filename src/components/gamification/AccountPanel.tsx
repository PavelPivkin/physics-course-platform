import { useEffect, useState, type ReactNode } from "react";
import { useAccount } from "./useAccount.ts";

const BASE = import.meta.env.BASE_URL.replace(/\/?$/, "/");

function secondsUntil(iso: string): number {
  return Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
}

function formatLeft(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Ожидание нажатия «Запустить» в боте: две настоящие ссылки (чтобы браузер не блокировал открытие) и отсчёт. */
function LoginWaiting() {
  const { account, state } = useAccount();
  const login = state.login!;
  const [left, setLeft] = useState(() => secondsUntil(login.expiresAt));

  useEffect(() => {
    const timer = window.setInterval(() => setLeft(secondsUntil(login.expiresAt)), 1000);
    return () => window.clearInterval(timer);
  }, [login.expiresAt]);

  if (login.state === "failed") {
    return (
      <div className="account-card">
        <p className="room-error" role="alert">{login.message}</p>
        <div className="account-actions">
          <button className="primary-button" type="button" onClick={() => void account.beginLogin()}>Попробовать снова</button>
          <button className="secondary-button" type="button" onClick={() => account.cancelLogin()}>Отмена</button>
        </div>
      </div>
    );
  }

  return (
    <div className="account-card">
      <p><strong>Откройте бота и нажмите «Запустить»</strong>: сайт сам заметит вход. Ссылка одноразовая и действует {formatLeft(left)}.</p>
      <div className="account-actions">
        {login.links.max && <a className="primary-button" href={login.links.max} target="_blank" rel="noreferrer noopener">Открыть MAX</a>}
        {login.links.telegram && <a className="primary-button" href={login.links.telegram} target="_blank" rel="noreferrer noopener">Открыть Telegram</a>}
        <button className="secondary-button" type="button" onClick={() => account.cancelLogin()}>Отмена</button>
      </div>
      <p className="account-wait" role="status">Ждём подтверждения в боте…</p>
    </div>
  );
}

export function LoginButton({ label = "Войти через MAX или Telegram" }: { label?: string }) {
  const { account, state } = useAccount();
  if (state.login) return <LoginWaiting />;
  return (
    <div className="account-card">
      <button className="primary-button" type="button" onClick={() => void account.beginLogin()}>{label}</button>
      {state.error && <p className="room-error" role="alert">{state.error}</p>}
    </div>
  );
}

/** Блок аккаунта на странице профиля. */
export function AccountPanel() {
  const { account, state } = useAccount();
  const [copied, setCopied] = useState(false);

  if (state.status === "disabled") {
    return <p className="profile-note">Вход через MAX и Telegram появится после запуска сервера. Пока прогресс хранится на этом устройстве.</p>;
  }
  if (state.status === "connecting") return <p className="profile-note" role="status">Подключаемся к серверу…</p>;
  if (state.status === "offline") {
    return (
      <div className="account-card">
        <p className="room-error" role="alert">{state.error}</p>
        <button className="secondary-button" type="button" onClick={() => void account.retry()}>Повторить</button>
      </div>
    );
  }
  if (state.status === "guest") {
    return (
      <>
        <p className="profile-note">Войдите, чтобы прогресс не потерялся, а друзья, дуэли и лига заработали. Гостевой прогресс перенесётся в аккаунт.</p>
        <LoginButton />
      </>
    );
  }

  const me = state.me!;
  const channel = me.notifyChannel === "max" ? "MAX" : me.notifyChannel === "telegram" ? "Telegram" : "бота";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(me.friendCode);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="account-card is-online">
      <p><strong>Вы вошли:</strong> {me.displayName} · через {channel}</p>
      <p className="profile-note">Прогресс хранится на сервере. Ваш код друга: <button className="code-chip" type="button" onClick={copy} title="Скопировать">{me.friendCode}</button>{copied ? " скопирован" : ""}</p>
      <label className="account-toggle">
        <input type="checkbox" checked={me.notifyEnabled} onChange={(event) => void account.updateNotifications(event.target.checked)} />
        <span>Напоминания и вызовы на дуэль в {channel}</span>
      </label>
      <div className="account-actions">
        <a className="secondary-button" href={`${BASE}friends/`}>Друзья</a>
        <a className="secondary-button" href={`${BASE}duels/`}>Дуэли</a>
        <a className="secondary-button" href={`${BASE}league/`}>Лига</a>
        <button className="secondary-button" type="button" onClick={() => { if (window.confirm("Выйти из аккаунта? Прогресс сохранён на сервере, а на этом устройстве будет очищен.")) void account.logout(); }}>Выйти</button>
      </div>
      {state.error && <p className="room-error" role="alert">{state.error}</p>}
    </div>
  );
}

/** Показывает содержимое только вошедшему игроку; остальным объясняет, что нужно сделать. */
export function AuthGate({ children, title }: { children: ReactNode; title: string }) {
  const { account, state } = useAccount();
  if (state.status === "online") return <>{children}</>;
  return (
    <section className="social-gate" aria-label={title}>
      <h2>{title}</h2>
      {state.status === "disabled" && (
        <p>Социальные функции работают через сервер, а он ещё не подключён к сайту. Для локальной проверки запустите <code>npm run api</code> и откройте сайт на <code>localhost</code>.</p>
      )}
      {state.status === "connecting" && <p role="status">Подключаемся к серверу…</p>}
      {state.status === "offline" && (
        <>
          <p className="room-error" role="alert">{state.error}</p>
          <button className="secondary-button" type="button" onClick={() => void account.retry()}>Повторить</button>
        </>
      )}
      {state.status === "guest" && (
        <>
          <p>Здесь живут друзья, дуэли и лига. Чтобы они появились, войдите через бота: пароль не нужен, прогресс с этого устройства сохранится.</p>
          <LoginButton />
        </>
      )}
    </section>
  );
}
