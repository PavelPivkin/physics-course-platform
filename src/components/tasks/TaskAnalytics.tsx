import { useEffect, useState } from "react";
import type { ApiClient } from "../../lib/gamification/api.ts";
import type { BankItemAnalytics } from "../../lib/bank/types.ts";
import { formatTimeLimit } from "../../lib/bank/format.ts";

export function TaskAnalytics({ id, api }: { id: string; api: ApiClient }) {
  const [data, setData] = useState<BankItemAnalytics | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let gone = false;
    api.bankAnalytics(id).then((result) => { if (!gone) setData(result); }).catch((reason) => {
      if (!gone) setError(reason instanceof Error ? reason.message : "Не удалось загрузить аналитику");
    });
    return () => { gone = true; };
  }, [api, id]);
  if (error) return <div className="alert alert-error"><span>{error}</span></div>;
  if (!data) return <div className="flex justify-center py-8"><span className="loading loading-spinner" /></div>;
  if (!data.attempts) {
    return (
      <div className="alert">
        <span>Пока нет попыток. Когда ученики начнут решать это задание, здесь появятся доля верных ответов, время и типичные ошибки.</span>
      </div>
    );
  }
  const pct = (value: number | null) => value == null ? "—" : `${Math.round(value * 100)}%`;
  return (
    <div className="grid gap-4">
      <div className="stats stats-vertical sm:stats-horizontal shadow w-full">
        <div className="stat"><div className="stat-title">Выдачи</div><div className="stat-value">{data.attempts}</div><div className="stat-desc">{data.uniqueStudents} учеников</div></div>
        <div className="stat"><div className="stat-title">Верных</div><div className="stat-value">{pct(data.correctRatio)}</div><div className="stat-desc">с первой: {pct(data.firstTryCorrectRatio)}</div></div>
        <div className="stat"><div className="stat-title">Время</div><div className="stat-value text-lg">{data.medianDurationSec == null ? "—" : formatTimeLimit(Math.round(data.medianDurationSec))}</div><div className="stat-desc">p75 {data.p75DurationSec == null ? "—" : formatTimeLimit(Math.round(data.p75DurationSec))} · p90 {data.p90DurationSec == null ? "—" : formatTimeLimit(Math.round(data.p90DurationSec))}</div></div>
      </div>
      <div>
        <p className="fieldset-legend px-0 py-1">Пропуски и тайм-ауты</p>
        <progress className="progress progress-secondary w-full" value={Math.round((data.skipRatio ?? 0) * 100)} max={100} />
        <p className="text-sm opacity-70">пропуски {pct(data.skipRatio)} · тайм-ауты {pct(data.timeoutRatio)} · подсказки {data.hintsUsedAvg == null ? "—" : data.hintsUsedAvg.toFixed(1)}</p>
      </div>
      {data.distractors.length > 0 && (
        <div>
          <p className="fieldset-legend px-0 py-1">Дистракторы</p>
          <ul className="list">
            {data.distractors.map((item) => (
              <li key={item.id} className="list-row"><span className="font-mono">{item.id}</span><span>{item.count}</span></li>
            ))}
          </ul>
        </div>
      )}
      {(data.boardsOpened || data.homework.open + data.homework.submitted + data.homework.confirmed + data.homework.returned > 0) && (
        <p className="text-sm opacity-80">Досок открыто: {data.boardsOpened ?? 0}. Домашка: открыто {data.homework.open}, сдано {data.homework.submitted}, принято {data.homework.confirmed}, возвращено {data.homework.returned}.</p>
      )}
    </div>
  );
}
