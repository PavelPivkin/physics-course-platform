import { useEffect, useState } from "react";
import { avatarItemById } from "../../data/avatarCatalog.ts";
import { devModeOf, streakStatus, type DevMode } from "../../lib/gamification/economy.ts";
import { hasFeatureAccess, resolveEntitlementConfig } from "../../lib/gamification/entitlements.ts";
import { composeLiveParentReport, parentReportHref } from "../../lib/gamification/liveParentReport.ts";
import { AccountPanel, FriendCodeChip, LogoutLink } from "./AccountPanel.tsx";
import { AvatarRenderer } from "./AvatarRenderer.tsx";
import ProfileStats from "./ProfileStats.tsx";
import { useProfileAudience } from "./socialShared.tsx";
import { useAccount } from "./useAccount.ts";
import { usePlayer, usePlayerStore } from "./usePlayer.ts";

/** Heroicons 24 outline, Clipboard Document. */
function ClipboardIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="size-5" aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18A2.25 2.25 0 0 0 20.25 16.5V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z"
      />
    </svg>
  );
}

/** Heroicons 24 outline, Check. */
function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="size-5" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
    </svg>
  );
}

const modeLabels: Array<{ mode: DevMode; label: string }> = [
  { mode: "guest", label: "Гость" },
  { mode: "subscriber", label: "Подписка" },
  { mode: "teacher", label: "Учитель" },
];

/** Профиль: аватар (по клику открывается сборка образа), имя, показатели, аккаунт и отчёт для родителей. */
export default function ProfileStudio({ base }: { base: string }) {
  const player = usePlayer();
  const store = usePlayerStore();
  const { account, state: accountState } = useAccount();
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const [nameDraft, setNameDraft] = useState<string | null>(null);

  const now = store.now();
  const entitlementConfig = resolveEntitlementConfig();
  const { progress, profile } = player;
  const streak = streakStatus(progress, now);
  const parentFull = hasFeatureAccess(profile, "full_parent_analytics", entitlementConfig, now);
  const titleItem = avatarItemById.get(player.avatar.titleId);
  const avatarHref = `${base}profile/avatar/`;
  const reportPageHref = `${base}parent-report/`;

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copyReport = async () => {
    try {
      const report = await composeLiveParentReport(
        player,
        store.now(),
        accountState.status === "online" && account.client ? () => account.client!.myOgeReport() : undefined,
      );
      await navigator.clipboard.writeText(parentReportHref(base, report));
      setCopied(true);
      setMessage("");
    } catch {
      setMessage("Не получилось скопировать. Откройте отчёт и нажмите «Поделиться».");
    }
  };

  const mode = devModeOf(profile);
  const audience = useProfileAudience();

  return (
    <>
      <section className="profile-card" aria-label="Профиль">
        <div className="profile-visual">
          <a className="profile-avatar" href={avatarHref} aria-label="Изменить образ">
            <AvatarRenderer config={player.avatar} size="100%" shape="card" animated label={`Аватар: ${profile.displayName}`} />
            <span className="profile-avatar-edit" aria-hidden="true">Изменить образ</span>
          </a>
          <p className="profile-title">{titleItem?.text ?? "Новичок лаборатории"}</p>
          <FriendCodeChip />
        </div>
        <div className="profile-identity">
          <label className="profile-name">
            <span>Имя</span>
            <input
              type="text"
              maxLength={24}
              value={nameDraft ?? profile.displayName}
              onChange={(event) => setNameDraft(event.target.value)}
              onBlur={() => {
                if (nameDraft !== null) {
                  store.setDisplayName(nameDraft);
                  void account.renameTo(nameDraft);
                }
                setNameDraft(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
          </label>
          <ProfileStats progress={progress} streak={streak} now={now} />
          <AccountPanel />
        </div>
      </section>

      {audience === "student" && (
        <section className="profile-panel profile-parent-report" aria-label="Отчёт для родителей">
          <header className="panel-heading">
            <p className="eyebrow">Для родителей</p>
            <div className="parent-report-title-row">
              <h2>
                <a href={reportPageHref}>Отчёт о прогрессе</a>
              </h2>
              <button
                className="btn btn-circle btn-outline btn-quiet btn-sm"
                type="button"
                onClick={() => void copyReport()}
                aria-label={copied ? "Ссылка скопирована" : "Скопировать ссылку на отчёт"}
              >
                {copied ? <CheckIcon /> : <ClipboardIcon />}
              </button>
            </div>
          </header>
          <div className="parent-report-copy">
            <p className="panel-text">Информация о том:</p>
            <ul className="report-list">
              <li>на какую отметку выходит ученик</li>
              <li>насколько стабильно решает</li>
              <li>как регулярно занимается</li>
            </ul>
            <p className="panel-text">
              {parentFull
                ? "В расширенной версии — ориентировочная готовность и рекомендации."
                : "Готовность и рекомендации открываются в расширенном отчёте по подписке."}
            </p>
          </div>
          <p className="panel-text small">В скопированной ссылке весь отчёт: он хранится только у тех, кому вы её отправите. На странице отчёта можно поделиться и обновить данные.</p>
          {message && <p className="panel-message" role="status" aria-live="polite">{message}</p>}
        </section>
      )}

      {entitlementConfig.intensiveOpenBeta && accountState.status !== "online" && (
        <section className="profile-panel dev-panel" aria-label="Режим тестирования">
          <header className="panel-heading">
            <p className="eyebrow">Режим тестирования</p>
            <h2>Роль и подписка</h2>
          </header>
          <p className="panel-text small">
            Пока идёт открытое тестирование, доступ не ограничивается: переключатель лишь меняет роль и тариф профиля. Чтобы увидеть сайт глазами пользователя без подписки, добавьте к адресу страницы <code>?paywall=1</code>.
          </p>
          <div className="mode-switch" role="group" aria-label="Режим тестирования">
            {modeLabels.map((item) => (
              <button
                key={item.mode}
                type="button"
                className={mode === item.mode ? "is-active" : ""}
                aria-pressed={mode === item.mode}
                onClick={() => store.setDevMode(item.mode)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>
      )}

      <LogoutLink />
    </>
  );
}
