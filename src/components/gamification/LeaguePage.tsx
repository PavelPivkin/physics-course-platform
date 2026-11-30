import type { League, LeagueStanding } from "../../types/social.ts";
import { AuthGate } from "./AccountPanel.tsx";
import { plural, SocialAvatar, SocialTabs, useLoad } from "./socialShared.tsx";
import { useAccount } from "./useAccount.ts";

const number = new Intl.NumberFormat("ru-RU");
/** Зона вылета включается, только когда в группе достаточно людей (правило сервера). */
const MIN_FOR_DEMOTION = 10;

function daysLeft(endsOn: string): number {
  const end = new Date(`${endsOn}T23:59:59`).getTime();
  return Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
}

function zoneOf(row: LeagueStanding, league: League, total: number): "up" | "down" | "" {
  if (row.rank <= league.promote) return "up";
  if (total >= MIN_FOR_DEMOTION && row.rank > total - league.demote) return "down";
  return "";
}

function LeagueContent() {
  const { account } = useAccount();
  const list = useLoad<League>(() => account.client!.league(), 60_000);
  const league = list.data;

  if (list.loading) return <p className="social-empty" role="status">Загружаем лигу…</p>;
  if (!league) return list.error ? <p className="room-error" role="alert">{list.error}</p> : null;

  const total = league.standings.length;
  const days = daysLeft(league.endsOn);
  const me = league.standings.find((row) => row.isMe);

  return (
    <>
      <section className="social-card" aria-label="Моя лига">
        <p className="eyebrow">Неделя {league.weekKey}</p>
        <h2 className="league-title">{league.tierName}</h2>
        <ol className="league-ladder" aria-label="Лестница лиг">
          {league.tierNames.map((name, index) => (
            <li key={name} className={index + 1 === league.tier ? "is-current" : index + 1 < league.tier ? "is-passed" : ""} aria-current={index + 1 === league.tier ? "step" : undefined}>
              {name}
            </li>
          ))}
        </ol>
        <p className="social-lead">
          Сезон заканчивается в воскресенье: {days > 0 ? `осталось ${days} ${plural(days, "день", "дня", "дней")}` : "последний день"}. Соревнуются {total} {plural(total, "игрок", "игрока", "игроков")}, очки — это Импульс за неделю.
          Топ-{league.promote} поднимается в следующую лигу{total >= MIN_FOR_DEMOTION ? `, последние ${league.demote} опускаются` : ""}.
        </p>
        {me && <p className="league-me">Вы на {me.rank}-м месте: {number.format(me.impulse)} имп.</p>}
      </section>

      <section className="social-card" aria-label="Таблица лиги">
        <h2>Таблица</h2>
        <ol className="league-table">
          {league.standings.map((row) => {
            const zone = zoneOf(row, league, total);
            return (
              <li key={row.userId} className={`league-row${row.isMe ? " is-me" : ""}${zone ? ` is-${zone}` : ""}`}>
                <span className="league-rank">{row.rank}</span>
                <SocialAvatar avatar={row.avatar} name={row.displayName} size={40} />
                <span className="league-name">{row.displayName}{row.isMe ? " (вы)" : ""}</span>
                <span className="league-zone" aria-label={zone === "up" ? "Зона повышения" : zone === "down" ? "Зона вылета" : undefined}>{zone === "up" ? "▲" : zone === "down" ? "▼" : ""}</span>
                <b className="league-score">{number.format(row.impulse)}</b>
              </li>
            );
          })}
        </ol>
        <p className="social-hint">▲ зона повышения · ▼ зона вылета. Решайте задачи и проходите «Пятиминутку»: каждый правильный ответ добавляет Импульс.</p>
        {list.error && <p className="room-error" role="alert">{list.error}</p>}
      </section>
    </>
  );
}

export default function LeaguePage({ base }: { base: string }) {
  return (
    <div className="social-page">
      <header className="social-head">
        <p className="eyebrow">Социальный режим</p>
        <h1>Лига</h1>
      </header>
      <SocialTabs base={base} active="league" />
      <AuthGate title="Войдите, чтобы попасть в лигу">
        <LeagueContent />
      </AuthGate>
    </div>
  );
}
