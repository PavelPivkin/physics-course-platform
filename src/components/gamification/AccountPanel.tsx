import { useEffect, useState, type ReactNode } from "react";
import { MessengerSettings } from "./MessengerSettings.tsx";
import { duelsEnabled } from "../../lib/gamification/features.ts";
import { useAccount } from "./useAccount.ts";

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

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </svg>
  );
}

function CopiedIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 13.5 9.5 18 19 7" />
    </svg>
  );
}

/** Код друга под аватаром: нажатие на код или иконку копирует его. */
export function FriendCodeChip() {
  const { state } = useAccount();
  const [copied, setCopied] = useState(false);
  const code = state.status === "online" ? state.me?.friendCode : undefined;

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!code) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      className={`code-chip${copied ? " is-copied" : ""}`}
      type="button"
      onClick={() => void copy()}
      aria-label={copied ? "Код скопирован" : `Код друга ${code}. Нажмите, чтобы скопировать`}
    >
      {code}
      {copied ? <CopiedIcon /> : <CopyIcon />}
    </button>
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
        <p className="profile-note">Войдите, чтобы прогресс не потерялся, а {duelsEnabled() ? "друзья, дуэли и лига" : "друзья и лига"} заработали. Гостевой прогресс перенесётся в аккаунт.</p>
        <LoginButton />
      </>
    );
  }

  return (
    <>
      <MessengerSettings />
      {state.error && <p className="room-error" role="alert">{state.error}</p>}
    </>
  );
}

/** «Выйти» внизу страницы профиля: спокойная ссылка, а не кнопка. Видна только вошедшему. */
export function LogoutLink() {
  const { account, state } = useAccount();
  if (state.status !== "online") return null;
  return (
    <div className="profile-logout">
      <button
        className="link-button"
        type="button"
        onClick={() => {
          if (window.confirm("Выйти из аккаунта? Прогресс сохранён на сервере, а на этом устройстве будет очищен.")) void account.logout();
        }}
      >
        Выйти из аккаунта
      </button>
    </div>
  );
}

/** Показывает содержимое только вошедшему игроку; остальным объясняет, что нужно сделать. */
export function AuthGate({ children, title, guestText }: { children: ReactNode; title: string; guestText?: string }) {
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
          <p>{guestText ?? `Здесь живут ${duelsEnabled() ? "друзья, дуэли и лига" : "друзья и лига"}. Чтобы они появились, войдите через бота: пароль не нужен, прогресс с этого устройства сохранится.`}</p>
          <LoginButton />
        </>
      )}
    </section>
  );
}
