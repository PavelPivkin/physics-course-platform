import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { duelsEnabled } from "../../lib/gamification/features.ts";
import { IconX } from "../tasks/icons.tsx";
import { MessengerSettings } from "./MessengerSettings.tsx";
import { OrbitLoader } from "./OrbitLoader.tsx";
import { useAccount } from "./useAccount.ts";

const ICONS_BASE = `${import.meta.env.BASE_URL.replace(/\/?$/, "/")}icons/messengers`;

function secondsUntil(iso: string): number {
  return Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
}

function formatLeft(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function MessengerLoginButton({
  href,
  icon,
  label,
}: {
  href: string;
  icon: string;
  label: string;
}) {
  return (
    <a className="btn btn-block min-h-12 gap-2" href={href} target="_blank" rel="noreferrer noopener">
      <img src={`${ICONS_BASE}/${icon}.svg`} alt="" width={24} height={24} className="size-6" draggable={false} />
      {label}
    </a>
  );
}

/** Окно входа: сразу показывает загрузку, затем ссылки на ботов и срок действия. */
function LoginDialog() {
  const { account, state } = useAccount();
  const login = state.login!;
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [left, setLeft] = useState(() => (login.expiresAt ? secondsUntil(login.expiresAt) : 0));

  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => {
      dialog.close();
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    if (!login.expiresAt) return;
    setLeft(secondsUntil(login.expiresAt));
    const timer = window.setInterval(() => setLeft(secondsUntil(login.expiresAt)), 1000);
    return () => window.clearInterval(timer);
  }, [login.expiresAt]);

  const close = () => account.cancelLogin();

  return (
    <dialog ref={ref} className="modal" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); close(); }}>
      <div className="modal-box w-[calc(100%-1rem)] max-w-md">
        <header className="mb-4 flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-lg font-bold">Вход</h2>
          <button className="btn btn-ghost btn-square shrink-0" type="button" onClick={close} aria-label="Закрыть окно">
            <IconX className="size-5" />
          </button>
        </header>

        {login.state === "creating" && (
          <div className="grid justify-items-center gap-4 py-4 text-center" role="status" aria-live="polite">
            <OrbitLoader size="lg" label="Создаём ссылку для входа" />
            <p>Создаём ссылку для входа…</p>
          </div>
        )}

        {login.state === "waiting" && (
          <div className="grid gap-4">
            <p>
              Откройте бота и нажмите «Запустить». Потом вернитесь на эту страницу — вход завершится сам.
            </p>
            <p className="text-sm text-base-content/70">Ссылка одноразовая, осталось {formatLeft(left)}.</p>
            <div className="grid gap-3">
              {login.links.max && (
                <MessengerLoginButton href={login.links.max} icon="max" label="Открыть MAX" />
              )}
              {login.links.telegram && (
                <MessengerLoginButton href={login.links.telegram} icon="telegram" label="Открыть Telegram" />
              )}
            </div>
            <p className="text-sm text-base-content/70" role="status">Ждём подтверждения в боте…</p>
          </div>
        )}

        {login.state === "failed" && (
          <div className="grid gap-4">
            <div role="alert" className="alert alert-error">
              <span>{login.message}</span>
            </div>
            <div className="modal-action">
              <button className="btn" type="button" onClick={close}>Закрыть</button>
              <button className="btn" type="button" onClick={() => void account.beginLogin()}>Попробовать снова</button>
            </div>
          </div>
        )}
      </div>
      <form method="dialog" className="modal-backdrop" onSubmit={(event) => { event.preventDefault(); close(); }}>
        <button aria-label="Закрыть окно" tabIndex={-1}>Закрыть</button>
      </form>
    </dialog>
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
  const open = Boolean(state.login);
  return (
    <div className="account-card">
      <button className="primary-button" type="button" disabled={open} onClick={() => void account.beginLogin()}>{label}</button>
      {state.error && !open && <p className="room-error" role="alert">{state.error}</p>}
      {open && <LoginDialog />}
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
        <p>
          {typeof location !== "undefined" && (location.hostname === "localhost" || location.hostname === "127.0.0.1")
            ? <>Социальные функции работают через сервер, а он ещё не подключён к сайту. Для локальной проверки запустите <code>npm run api</code> и откройте сайт на <code>localhost</code>.</>
            : "Вход сейчас недоступен. Обновите страницу или попробуйте позже."}
        </p>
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
