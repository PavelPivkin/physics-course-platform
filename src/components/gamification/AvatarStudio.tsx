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
import { describeAcquisition, ECONOMY, isItemOwned, itemPrice } from "../../lib/gamification/economy.ts";
import type { AvatarConfig, AvatarSlot } from "../../types/gamification.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";
import { Currency } from "./Currency.tsx";
import { usePlayer, usePlayerStore } from "./usePlayer.ts";

/** Сборка образа и магазин Люменов. Открывается по клику на аватар в профиле. */
export default function AvatarStudio({ base }: { base: string }) {
  const player = usePlayer();
  const store = usePlayerStore();
  const [slot, setSlot] = useState<AvatarSlot>("hairStyle");
  const [preview, setPreview] = useState<Partial<AvatarConfig>>({});
  const [message, setMessage] = useState("");

  const { progress, profile } = player;
  const config: AvatarConfig = { ...player.avatar, ...preview };
  const items = useMemo(() => itemsForSlot(slot), [slot]);
  const previewItem = avatarItemById.get(preview[slot] ?? "");
  const previewOwned = previewItem ? isItemOwned(progress, previewItem) : true;
  const previewPrice = previewItem ? itemPrice(previewItem) : null;
  const titleItem = avatarItemById.get(config.titleId);
  const activeBet = progress.bet?.status === "active" ? progress.bet : null;

  const clearPreview = (target: AvatarSlot) =>
    setPreview((current) => {
      const next = { ...current };
      delete next[target];
      return next;
    });

  const pick = (item: AvatarItem) => {
    setMessage("");
    if (isItemOwned(progress, item)) {
      const result = store.equip(item.id);
      if (!result.ok) setMessage(result.reason ?? "");
      clearPreview(item.slot);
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
    clearPreview(item.slot);
    setMessage(`Куплено: ${item.name}`);
  };

  const act = (result: { ok: boolean; reason?: string }, okText: string) => setMessage(result.ok ? okText : result.reason ?? "");

  return (
    <div className="avatar-studio">
      <h1 className="sr-only">Мой образ</h1>
      <a className="back-link" href={`${base}profile/`}>← К профилю</a>

      <div className="avatar-layout">
        <aside className="avatar-preview" aria-label="Предпросмотр образа">
          <div className="avatar-preview-art">
            <AvatarRenderer config={config} size="100%" shape="card" animated label={`Аватар: ${profile.displayName}`} />
          </div>
          <div className="avatar-preview-info">
            <strong>{profile.displayName}</strong>
            <span className="avatar-preview-title">{titleItem?.text ?? "Новичок лаборатории"}</span>
            <Currency kind="lumens" amount={progress.lumens} />
          </div>
        </aside>

        <div className="avatar-main">
          <section className="profile-panel" aria-label="Редактор образа">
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
                const price = itemPrice(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="listitem"
                    className={`item-chip rarity-${item.rarity} ${equipped ? "is-equipped" : ""} ${previewed ? "is-previewed" : ""}`}
                    onClick={() => pick(item)}
                    aria-pressed={equipped || previewed}
                    aria-label={`${item.name}: ${equipped ? "надето" : owned ? "есть" : describeAcquisition(item)}`}
                  >
                    {item.slot === "titleId" ? (
                      <span className="item-title-text">{item.text}</span>
                    ) : (
                      <AvatarRenderer config={{ ...config, [item.slot]: item.id }} size={64} shape="circle" label={item.name} />
                    )}
                    <span className="item-name">{item.name}</span>
                    <span className="item-status">
                      {equipped ? "Надето" : owned ? "Есть" : price !== null ? <Currency kind="lumens" amount={price} /> : describeAcquisition(item)}
                    </span>
                  </button>
                );
              })}
            </div>
            {previewItem && !previewOwned && (
              <div className="buy-bar" role="group" aria-label="Покупка предмета">
                <div>
                  <strong>{previewItem.name}</strong>
                  <span>{rarityLabels[previewItem.rarity]} · {previewPrice !== null ? <Currency kind="lumens" amount={previewPrice} /> : describeAcquisition(previewItem)}</span>
                </div>
                {previewPrice !== null ? (
                  <button className="primary-button" type="button" disabled={progress.lumens < previewPrice} onClick={() => buy(previewItem)}>
                    {progress.lumens < previewPrice ? "Не хватает люменов" : "Купить и надеть"}
                  </button>
                ) : (
                  <span className="buy-lock">Этот предмет выдаётся за достижение</span>
                )}
                <button className="secondary-button" type="button" onClick={() => { clearPreview(slot); setMessage(""); }}>Отмена</button>
              </div>
            )}
            <p className="panel-message" role="status" aria-live="polite">{message}</p>
          </section>

          <section className="profile-panel" aria-label="Магазин Люменов">
            <header className="panel-heading">
              <h2>Магазин</h2>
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
                <Currency kind="lumens" amount={STREAK_FREEZE_PRICE} /> купить
              </button>
            </div>
            <div className="shop-row">
              <div>
                <strong>Ставка на серию</strong>
                <span>
                  {activeBet ? (
                    <>Ставка <Currency kind="lumens" amount={activeBet.stake} />: дойди до серии {activeBet.targetStreak} дн. и получи <Currency kind="lumens" amount={ECONOMY.bet.payout} />.</>
                  ) : (
                    <>Поставь <Currency kind="lumens" amount={ECONOMY.bet.stake} />, что продержишься ещё {ECONOMY.bet.days} дней подряд, и получи <Currency kind="lumens" amount={ECONOMY.bet.payout} />.</>
                  )}
                </span>
              </div>
              <button
                className="secondary-button"
                type="button"
                disabled={Boolean(activeBet) || progress.currentStreak < 1 || progress.lumens < ECONOMY.bet.stake}
                onClick={() => act(store.placeStreakBet(), "Ставка сделана. Удачи!")}
              >
                {activeBet ? "Ставка идёт" : <><Currency kind="lumens" amount={ECONOMY.bet.stake} /> поставить</>}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
