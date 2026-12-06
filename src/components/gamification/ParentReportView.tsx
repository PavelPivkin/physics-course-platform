import { useCallback, useEffect, useRef, useState } from "react";
import { pluralRu } from "../../lib/gamification/currency.ts";
import { composeLiveParentReport, parentReportHref } from "../../lib/gamification/liveParentReport.ts";
import { decodeReport, type ParentReport } from "../../lib/gamification/report.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";
import { CornerLoader } from "./OrbitLoader.tsx";
import { FlameIcon, ImpulseIcon } from "./PlayerHud.tsx";
import { useAccount } from "./useAccount.ts";
import { useDelayedPending } from "./useLoadingGate.ts";
import { usePlayer, usePlayerStore } from "./usePlayer.ts";

const number = new Intl.NumberFormat("ru-RU");

function formatDate(value: string): string {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}.${month}.${year}` : value;
}

/** Heroicons 24 outline, Arrow Up On Square. */
function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="size-5" aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M9 8.25H7.5a2.25 2.25 0 0 0-2.25 2.25v9a2.25 2.25 0 0 0 2.25 2.25h9a2.25 2.25 0 0 0 2.25-2.25v-9a2.25 2.25 0 0 0-2.25-2.25H15m0-3-3-3m0 0-3 3m3-3V15"
      />
    </svg>
  );
}

/** Страница только для чтения: данные берутся из адреса и никуда не отправляются. */
export default function ParentReportView({ base }: { base: string }) {
  const player = usePlayer();
  const store = usePlayerStore();
  const { account, state: accountState } = useAccount();
  const [report, setReport] = useState<ParentReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const started = useRef(false);
  const inFlight = useRef(false);
  const slow = useDelayedPending(pending);

  const fetchOge = useCallback(() => {
    if (accountState.status === "online" && account.client) return account.client.myOgeReport();
    return Promise.resolve(undefined);
  }, [account, accountState.status]);

  const refreshLive = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (report) setPending(true);
    setStatus("");
    try {
      const live = await composeLiveParentReport(player, store.now(), fetchOge);
      history.replaceState(null, "", parentReportHref(base, live));
      setReport(live);
      setFailed(false);
    } catch {
      if (report) setStatus("Не получилось обновить. Показаны прежние данные.");
      else setFailed(true);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }, [base, fetchOge, player, report, store]);

  useEffect(() => {
    if (started.current) return;
    const raw = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("r");
    if (raw) {
      const decoded = decodeReport(raw);
      setReport(decoded);
      setFailed(!decoded);
      started.current = true;
      return;
    }
    if (accountState.status === "connecting") return;
    started.current = true;
    void refreshLive();
  }, [accountState.status, refreshLive]);

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 1800);
    return () => window.clearTimeout(timer);
  }, [status]);

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Отчёт о прогрессе", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setStatus("Ссылка скопирована");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        setStatus("Ссылка скопирована");
      } catch {
        setStatus("Скопируйте ссылку из адресной строки");
      }
    }
  };

  const canRefresh = Boolean(report && report.token && report.token === player.profile.parentReportToken);

  return (
    <div className="parent-report">
      <section className="catalog-intro parent-report-intro">
        <p className="eyebrow">Для родителей</p>
        <div className="parent-report-title-row">
          <h1>Отчёт о прогрессе</h1>
          {report && (
            <div className="parent-report-actions">
              <button
                className="btn btn-circle btn-outline btn-quiet btn-sm"
                type="button"
                aria-label="Поделиться ссылкой"
                onClick={() => void share()}
              >
                <ShareIcon />
              </button>
              {canRefresh && (
                <button className="btn btn-secondary btn-sm" type="button" aria-busy={slow} onClick={() => void refreshLive()}>
                  Свежие данные
                </button>
              )}
            </div>
          )}
        </div>
        {status && <p className="panel-message" role="status" aria-live="polite">{status}</p>}
      </section>
      {slow && <CornerLoader label="Обновляем отчёт" />}

      {failed ? (
        <div className="report-empty">
          <h2>Отчёт не найден</h2>
          <p>Ссылка повреждена или обрезана. Попросите ученика создать новую ссылку в профиле.</p>
          <a className="secondary-button" href={`${base}profile/`}>Открыть профиль</a>
        </div>
      ) : !report ? (
        <div className="report-empty"><p>Загружаем отчёт…</p></div>
      ) : (
        <ReportBody report={report} />
      )}
    </div>
  );
}

function ReportBody({ report }: { report: ParentReport }) {
  return (
    <>
      <section className="report-hero">
        <AvatarRenderer config={report.avatar} size={120} shape="card" label={`Аватар: ${report.name}`} />
        <div>
          <p className="eyebrow">Отчёт сформирован {formatDate(report.generatedOn)}</p>
          <h2>{report.name}</h2>
          <p className="panel-text">Подготовка к ОГЭ по физике: регулярность, пройденные темы и навыки.</p>
        </div>
      </section>

      <dl className="profile-stats report-stats">
        <div><dt><FlameIcon /> Серия сейчас</dt><dd>{report.currentStreak} дн.</dd></div>
        <div><dt>Лучшая серия</dt><dd>{report.longestStreak} дн.</dd></div>
        <div><dt><ImpulseIcon /> Импульс за неделю</dt><dd>{number.format(report.weeklyImpulse)}</dd></div>
        <div><dt>Пройдено узлов карты</dt><dd>{report.nodesDone} из {report.nodesTotal}</dd></div>
      </dl>

      {report.oge?.available ? (
        <section className="profile-panel">
          <header className="panel-heading">
            <p className="eyebrow">Ориентир по ОГЭ</p>
            <h2>Сейчас выходит на отметку {report.oge.mark}</h2>
          </header>
          <p className="panel-text">За сделанные задания с автопроверкой набирается {report.oge.primary} из {report.oge.primaryMax} первичных баллов. Нерешённые и развёрнутые без балла считаются как ноль.</p>
          {report.oge.nextMark && report.oge.nextNeed != null && (
            <p className="panel-text">До отметки {report.oge.nextMark} не хватает {report.oge.nextNeed} {report.oge.nextNeed === 1 ? "балла" : "баллов"}.</p>
          )}
          {report.oge.firstTryTotal ? (
            <p className="panel-text">С первой попытки без ошибки — {report.oge.firstTryCorrect} из {report.oge.firstTryTotal}. За последние 14 дней занимался(ась) {report.oge.daysActive14} {pluralRu(report.oge.daysActive14 ?? 0, "день", "дня", "дней")}.</p>
          ) : (
            <p className="panel-text">За последние 14 дней занимался(ась) {report.oge.daysActive14} {pluralRu(report.oge.daysActive14 ?? 0, "день", "дня", "дней")}.</p>
          )}
          <p className="panel-text small">Шкала {report.oge.scaleYear ?? 2026} — федеральная рекомендация, не прогноз экзамена. Регион может утвердить другие границы.</p>
        </section>
      ) : report.oge ? (
        <section className="profile-panel">
          <header className="panel-heading">
            <p className="eyebrow">Ориентир по ОГЭ</p>
            <h2>Отметка появится позже</h2>
          </header>
          <p className="panel-text">Оценка считается по сохранённым в аккаунте решениям заданий бланка. Пока их нет, показываем регулярность и навыки ниже.</p>
        </section>
      ) : null}

      {report.full && (
        <section className="profile-panel">
          <header className="panel-heading">
            <p className="eyebrow">Расширенный отчёт</p>
            <h2>Готовность по тренажёрам: {report.full.readiness}%</h2>
          </header>
          <div className="meter" role="img" aria-label={`Готовность ${report.full.readiness}%`}>
            <span style={{ width: `${report.full.readiness}%` }} />
          </div>
          <p className="panel-text small">Это ориентир по результатам тренажёров на сайте, а не прогноз экзаменационной оценки.</p>
          <h3 className="report-subheading">Что повторить дальше</h3>
          <ul className="report-list">
            {report.full.recommendations.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </section>
      )}

      <section className="profile-panel">
        <header className="panel-heading">
          <p className="eyebrow">Пройденные темы</p>
          <h2>Карта подготовки</h2>
        </header>
        {report.doneTitles.length ? (
          <ul className="report-list">{report.doneTitles.map((title) => <li key={title}>{title}</li>)}</ul>
        ) : (
          <p className="panel-text">Пока нет пройденных узлов — ученик только начинает.</p>
        )}
      </section>

      <section className="profile-panel">
        <header className="panel-heading">
          <p className="eyebrow">Разделы</p>
          <h2>Точность ответов</h2>
        </header>
        {report.skills.length ? (
          <div className="skill-bars">
            {report.skills.map((item) => {
              const ratio = item.total ? Math.round((item.correct / item.total) * 100) : 0;
              return (
                <div key={item.skill}>
                  <span>{item.skill}</span>
                  <i><b style={{ width: `${ratio}%` }} /></i>
                  <small>{item.correct}/{item.total}</small>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="panel-text">Пока нет сохранённых ответов по разделам.</p>
        )}
      </section>
    </>
  );
}
