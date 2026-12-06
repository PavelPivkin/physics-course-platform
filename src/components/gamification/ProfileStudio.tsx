import { useState } from "react";
import { avatarItemById, STREAK_FREEZE_MAX } from "../../data/avatarCatalog.ts";
import { devModeOf, streakStatus, type DevMode } from "../../lib/gamification/economy.ts";
import { hasFeatureAccess, resolveEntitlementConfig } from "../../lib/gamification/entitlements.ts";
import { computeNodeStatuses } from "../../lib/gamification/graph.ts";
import { buildReport, encodeReport } from "../../lib/gamification/report.ts";
import ProfileGroupsCard from "../groups/ProfileGroupsCard.tsx";
import { AccountPanel, LogoutLink } from "./AccountPanel.tsx";
import { AvatarRenderer } from "./AvatarRenderer.tsx";
import { FlameIcon, ImpulseIcon, LumenIcon } from "./PlayerHud.tsx";
import { useProfileAudience } from "./socialShared.tsx";
import { useAccount } from "./useAccount.ts";
import { usePlayer, usePlayerStore } from "./usePlayer.ts";

const number = new Intl.NumberFormat("ru-RU");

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
  const [reportUrl, setReportUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [nameDraft, setNameDraft] = useState<string | null>(null);

  const now = store.now();
  const entitlementConfig = resolveEntitlementConfig();
  const { progress, profile } = player;
  const streak = streakStatus(progress, now);
  const fullAccess = hasFeatureAccess(profile, "intensive_full_graph", entitlementConfig, now);
  const parentFull = hasFeatureAccess(profile, "full_parent_analytics", entitlementConfig, now);
  const titleItem = avatarItemById.get(player.avatar.titleId);
  const avatarHref = `${base}profile/avatar/`;

  const createReport = async () => {
    const statuses = computeNodeStatuses(progress, fullAccess, now);
    let oge;
    if (accountState.status === "online" && account.client) {
      try { oge = await account.client.myOgeReport(); }
      catch { oge = { available: false }; }
    }
    const report = buildReport(player, statuses, now, parentFull, undefined, oge ?? { available: false });
    setReportUrl(`${window.location.origin}${base}parent-report/#r=${encodeReport(report)}`);
    setCopied(false);
    setMessage("");
  };

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(reportUrl);
      setCopied(true);
    } catch {
      setMessage("Скопируйте ссылку вручную: выделите её в поле.");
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
          <dl className="profile-stats">
            <div className={`is-${streak.state}`}><dt><FlameIcon /> Серия</dt><dd>{streak.current} дн.</dd></div>
            <div><dt>Рекорд серии</dt><dd>{progress.longestStreak} дн.</dd></div>
            <div><dt><ImpulseIcon /> Импульс</dt><dd>{number.format(progress.totalImpulse)}</dd></div>
            <div><dt>За неделю</dt><dd>{number.format(progress.weeklyImpulse)}</dd></div>
            <div><dt><LumenIcon /> Люмены</dt><dd>{number.format(progress.lumens)}</dd></div>
            <div><dt>Заморозки</dt><dd>{progress.streakFreezes} / {STREAK_FREEZE_MAX}</dd></div>
          </dl>
          <AccountPanel />
        </div>
      </section>

      <ProfileGroupsCard base={base} />

      {audience === "teacher" && (
        <p className="profile-quiet-links">
          Игры, которые видят ученики:{" "}
          <a href={`${base}duels/`}>Дуэли</a>
          <span aria-hidden="true"> · </span>
          <a href={`${base}battle/`}>Борьба умов</a>
          <span aria-hidden="true"> · </span>
          <a href={`${base}league/`}>Лига</a>
        </p>
      )}

      <section className="profile-panel" aria-label="Отчёт для родителей">
        <header className="panel-heading">
          <p className="eyebrow">Для родителей</p>
          <h2>Отчёт о прогрессе</h2>
        </header>
        <p className="panel-text">
          Ссылка открывает страницу только для чтения: на какую отметку выходит ученик, насколько стабильно решает и как регулярно занимается.
          {parentFull
            ? " В расширенную версию входят ориентировочная готовность и рекомендации."
            : " Расширенный отчёт с готовностью и рекомендациями доступен по подписке."}
        </p>
        <button className="primary-button" type="button" onClick={() => void createReport()}>Создать ссылку <span>→</span></button>
        {reportUrl && (
          <div className="report-link">
            <input type="text" readOnly value={reportUrl} aria-label="Ссылка на отчёт" onFocus={(event) => event.currentTarget.select()} />
            <button className="secondary-button" type="button" onClick={copyReport}>{copied ? "Скопировано" : "Копировать"}</button>
            <a className="secondary-button" href={reportUrl} target="_blank" rel="noreferrer">Открыть</a>
          </div>
        )}
        <p className="panel-text small">Данные отчёта находятся в самой ссылке и хранятся только у тех, кому вы её отправите. Чтобы обновить отчёт, создайте ссылку заново.</p>
        {message && <p className="panel-message" role="status" aria-live="polite">{message}</p>}
      </section>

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
