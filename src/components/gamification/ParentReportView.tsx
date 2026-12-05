import { useEffect, useState } from "react";
import { pluralRu } from "../../lib/gamification/currency.ts";
import { decodeReport, type ParentReport } from "../../lib/gamification/report.ts";
import { AvatarRenderer } from "./AvatarRenderer.tsx";
import { FlameIcon, ImpulseIcon } from "./PlayerHud.tsx";

const number = new Intl.NumberFormat("ru-RU");

function formatDate(value: string): string {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}.${month}.${year}` : value;
}

/** Страница только для чтения: данные берутся из адреса и никуда не отправляются. */
export default function ParentReportView({ base }: { base: string }) {
  const [report, setReport] = useState<ParentReport | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const raw = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("r");
    const decoded = raw ? decodeReport(raw) : null;
    setReport(decoded);
    setFailed(!decoded);
  }, []);

  if (failed) {
    return (
      <div className="report-empty">
        <h2>Отчёт не найден</h2>
        <p>Ссылка повреждена или обрезана. Попросите ученика создать новую ссылку в профиле.</p>
        <a className="secondary-button" href={`${base}profile/`}>Открыть профиль</a>
      </div>
    );
  }
  if (!report) return <div className="report-empty"><p>Загружаем отчёт…</p></div>;

  return (
    <div className="parent-report">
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
    </div>
  );
}
