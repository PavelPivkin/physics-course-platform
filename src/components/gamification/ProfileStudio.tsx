import { useMemo, useState } from "react";
import {
  avatarItemById,
  avatarSlotLabels,
  avatarSlotOrder,
  itemsForSlot,
  rarityLabels,
  STREAK_FREEZE_MAX,
  STREAK_FREEZE_PRICE,
  type AvatarItem,
} from "../../data/avatarCatalog.ts";
import { describeAcquisition, devModeOf, ECONOMY, isItemOwned, streakStatus, type DevMode } from "../../lib/gamification/economy.ts";
import { hasFeatureAccess, resolveEntitlementConfig } from "../../lib/gamification/entitlements.ts";
import { computeNodeStatuses } from "../../lib/gamification/graph.ts";
import { buildReport, encodeReport } from "../../lib/gamification/report.ts";
import type { AvatarConfig, AvatarSlot } from "../../types/gamification.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";
import { AccountPanel } from "./AccountPanel.tsx";
import { FlameIcon, ImpulseIcon, LumenIcon } from "./PlayerHud.tsx";
import { useAccount } from "./useAccount.ts";
import { usePlayer, usePlayerStore } from "./usePlayer.ts";

const number = new Intl.NumberFormat("ru-RU");

const modeLabels: Array<{ mode: DevMode; label: string }> = [
  { mode: "guest", label: "Гость" },
  { mode: "subscriber", label: "Подписка" },
  { mode: "teacher", label: "Учитель" },
];

export default function ProfileStudio({ base }: { base: string }) {
  const player = usePlayer();
  const store = usePlayerStore();
  const { account, state: accountState } = useAccount();
  const [slot, setSlot] = useState<AvatarSlot>("hairStyle");
  const [preview, setPreview] = useState<Partial<AvatarConfig>>({});
  const [message, setMessage] = useState("");
  const [reportUrl, setReportUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [nameDraft, setNameDraft] = useState<string | null>(null);

  const now = store.now();
  const entitlementConfig = resolveEntitlementConfig();
  const { progress, profile } = player;
  const config: AvatarConfig = { ...player.avatar, ...preview };
  const streak = streakStatus(progress, now);
  const fullAccess = hasFeatureAccess(profile, "intensive_full_graph", entitlementConfig, now);
  const parentFull = hasFeatureAccess(profile, "full_parent_analytics", entitlementConfig, now);
  const items = useMemo(() => itemsForSlot(slot), [slot]);
  const previewItem = avatarItemById.get(preview[slot] ?? "");
  const previewOwned = previewItem ? isItemOwned(progress, previewItem) : true;
  const titleItem = avatarItemById.get(config.titleId);

  const pick = (item: AvatarItem) => {
    setMessage("");
    if (isItemOwned(progress, item)) {
      const result = store.equip(item.id);
      if (!result.ok) setMessage(result.reason ?? "");
      setPreview((current) => {
        const next = { ...current };
        delete next[item.slot];
        return next;
      });
    } else {
      setPreview((current) => ({ ...current, [item.slot]: item.id }));
    }
  };

  const buy = (item: AvatarItem) => {
    const result = store.purchase(item.id);
    if (!result.ok) {
      setMessage(result.reason ?? "Не получилось купить");
      return;
    }
    store.equip(item.id);
    setPreview((current) => {
      const next = { ...current };
      delete next[item.slot];
      return next;
    });
    setMessage(`Куплено: ${item.name}`);
  };

  const cancelPreview = () => {
    setPreview((current) => {
      const next = { ...current };
      delete next[slot];
      return next;
    });
    setMessage("");
  };

  const act = (result: { ok: boolean; reason?: string }, okText: string) => setMessage(result.ok ? okText : result.reason ?? "");

  const createReport = () => {
    const statuses = computeNodeStatuses(progress, fullAccess, now);
    const report = buildReport(player, statuses, now, parentFull);
    setReportUrl(`${window.location.origin}${base}parent-report/#r=${encodeReport(report)}`);
    setCopied(false);
  };

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(reportUrl);
      setCopied(true);
    } catch {
      setMessage("Скопируйте ссылку вручную: выделите её в поле.");
    }
  };

  const activeBet = progress.bet?.status === "active" ? progress.bet : null;
  const mode = devModeOf(profile);

  return (
    <div className="profile-studio">
      <section className="profile-card" aria-label="Профиль">
        <div className="profile-avatar">
          <AvatarRenderer config={config} size="100%" shape="card" label={`Аватар: ${profile.displayName}`} />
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
          <p className="profile-title">{titleItem?.text ?? "Новичок лаборатории"}</p>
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

      <section className="profile-panel" aria-label="Редактор аватара">
        <header className="panel-heading">
          <p className="eyebrow">Аватар</p>
          <h2>Собери свой образ</h2>
        </header>
        <div className="slot-tabs" role="tablist" aria-label="Разделы редактора">
          {avatarSlotOrder.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={slot === value}
              className={slot === value ? "is-active" : ""}
              onClick={() => { setSlot(value); setMessage(""); }}
            >
              {avatarSlotLabels[value]}
            </button>
          ))}
        </div>
        <div className="item-grid" role="list">
          {items.map((item) => {
            const owned = isItemOwned(progress, item);
            const equipped = player.avatar[item.slot] === item.id;
            const previewed = preview[item.slot] === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="listitem"
                className={`item-chip rarity-${item.rarity} ${equipped ? "is-equipped" : ""} ${previewed ? "is-previewed" : ""}`}
                onClick={() => pick(item)}
                aria-pressed={equipped || previewed}
              >
                {item.slot === "titleId" ? (
                  <span className="item-title-text">{item.text}</span>
                ) : (
                  <AvatarRenderer config={{ ...config, [item.slot]: item.id }} size={64} shape="circle" label={item.name} />
                )}
                <span className="item-name">{item.name}</span>
                <span className="item-status">
                  {equipped ? "Надето" : owned ? "Есть" : describeAcquisition(item)}
                </span>
              </button>
            );
          })}
        </div>
        {previewItem && !previewOwned && (
          <div className="buy-bar" role="group" aria-label="Покупка предмета">
            <div>
              <strong>{previewItem.name}</strong>
              <span>{rarityLabels[previewItem.rarity]} · {describeAcquisition(previewItem)}</span>
            </div>
            {previewItem.acquisition.kind === "price" ? (
              <button
                className="primary-button"
                type="button"
                disabled={progress.lumens < previewItem.acquisition.lumens}
                onClick={() => buy(previewItem)}
              >
                {progress.lumens < previewItem.acquisition.lumens ? "Не хватает люменов" : "Купить и надеть"}
              </button>
            ) : (
              <span className="buy-lock">Этот предмет выдаётся за достижение</span>
            )}
            <button className="secondary-button" type="button" onClick={cancelPreview}>Отмена</button>
          </div>
        )}
        <p className="panel-message" role="status" aria-live="polite">{message}</p>
      </section>

      <section className="profile-panel" aria-label="Серия дней">
        <header className="panel-heading">
          <p className="eyebrow">Серия дней</p>
          <h2>Береги огонёк</h2>
        </header>
        <div className="shop-row">
          <div>
            <strong>Заморозка серии</strong>
            <span>Спасает серию, если пропустил день. Хранится до {STREAK_FREEZE_MAX} шт.</span>
          </div>
          <button
            className="secondary-button"
            type="button"
            disabled={progress.lumens < STREAK_FREEZE_PRICE || progress.streakFreezes >= STREAK_FREEZE_MAX}
            onClick={() => act(store.buyStreakFreeze(), "Заморозка куплена")}
          >
            {STREAK_FREEZE_PRICE} лм · купить
          </button>
        </div>
        <div className="shop-row">
          <div>
            <strong>Ставка на серию</strong>
            <span>
              {activeBet
                ? `Ставка ${activeBet.stake} лм: дойди до серии ${activeBet.targetStreak} дн. и получи ${ECONOMY.bet.payout} лм.`
                : `Поставь ${ECONOMY.bet.stake} лм, что продержишься ещё ${ECONOMY.bet.days} дней подряд, и получи ${ECONOMY.bet.payout} лм.`}
            </span>
          </div>
          <button
            className="secondary-button"
            type="button"
            disabled={Boolean(activeBet) || progress.currentStreak < 1 || progress.lumens < ECONOMY.bet.stake}
            onClick={() => act(store.placeStreakBet(), "Ставка сделана. Удачи!")}
          >
            {activeBet ? "Ставка идёт" : `${ECONOMY.bet.stake} лм · поставить`}
          </button>
        </div>
      </section>

      <section className="profile-panel" aria-label="Отчёт для родителей">
        <header className="panel-heading">
          <p className="eyebrow">Для родителей</p>
          <h2>Отчёт о прогрессе</h2>
        </header>
        <p className="panel-text">
          Ссылка открывает страницу только для чтения: регулярность занятий, пройденные темы и навыки.
          {parentFull
            ? " В расширенную версию входят ориентировочная готовность и рекомендации."
            : " Расширенный отчёт с готовностью и рекомендациями доступен по подписке."}
        </p>
        <button className="primary-button" type="button" onClick={createReport}>Создать ссылку <span>→</span></button>
        {reportUrl && (
          <div className="report-link">
            <input type="text" readOnly value={reportUrl} aria-label="Ссылка на отчёт" onFocus={(event) => event.currentTarget.select()} />
            <button className="secondary-button" type="button" onClick={copyReport}>{copied ? "Скопировано" : "Копировать"}</button>
            <a className="secondary-button" href={reportUrl} target="_blank" rel="noreferrer">Открыть</a>
          </div>
        )}
        <p className="panel-text small">Данные отчёта находятся в самой ссылке и хранятся только у тех, кому вы её отправите. Чтобы обновить отчёт, создайте ссылку заново.</p>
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
    </div>
  );
}
