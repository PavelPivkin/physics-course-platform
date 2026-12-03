import { useEffect, useMemo, useState } from "react";
import { graphLanes, graphNodeById, graphNodes, REFRESH_AFTER_DAYS, type GraphNode } from "../../data/intensiveGraph.ts";
import { ECONOMY } from "../../lib/gamification/economy.ts";
import { FEATURE_LABELS, hasFeatureAccess, resolveEntitlementConfig } from "../../lib/gamification/entitlements.ts";
import { computeNodeStatuses, currentNodeIds, graphSummary, isNodeStale, nodeQuiz } from "../../lib/gamification/graph.ts";
import type { GraphNodeStatus } from "../../types/gamification.ts";
import { usePlayer, usePlayerStore } from "./usePlayer.ts";
import { Currency } from "./Currency.tsx";
import { boardTasksForTopic, boardTaskHref } from "../../data/boardTasks.ts";

const STATUS_LABEL: Record<GraphNodeStatus, string> = {
  locked: "Закрыт",
  available: "Доступен",
  completed: "Пройден",
  needs_refresh: "Пора освежить",
  paywalled: "По подписке",
};

function StatusGlyph({ status, kind }: { status: GraphNodeStatus; kind: GraphNode["kind"] }) {
  const common = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
  if (status === "completed") return <svg {...common}><path d="M5 12.5l4.2 4.2L19 7" /></svg>;
  if (status === "needs_refresh") return <svg {...common}><path d="M20 12a8 8 0 1 1-2.6-5.9" /><path d="M20 4v5h-5" /></svg>;
  if (status === "locked") return <svg {...common}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
  if (status === "paywalled") return <svg {...common}><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" /></svg>;
  if (kind === "boss" || kind === "final") return <svg {...common}><path d="M6 20V5l12 3-12 3" /></svg>;
  return <svg {...common}><path d="M8 5l11 7-11 7z" /></svg>;
}

export default function IntensiveGraphMap({ base }: { base: string }) {
  const player = usePlayer();
  const store = usePlayerStore();
  const [openId, setOpenId] = useState<string | null>(null);

  const now = store.now();
  const config = resolveEntitlementConfig();
  const fullAccess = hasFeatureAccess(player.profile, "intensive_full_graph", config, now);
  const statuses = useMemo(
    () => computeNodeStatuses(player.progress, fullAccess, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [player.progress, fullAccess],
  );
  const summary = graphSummary(statuses);
  const nextId = currentNodeIds(statuses).find((id) => statuses[id] === "available") ?? graphNodes.find((node) => statuses[node.id] === "needs_refresh")?.id;
  const next = nextId ? graphNodeById.get(nextId) : undefined;
  const opened = openId ? graphNodeById.get(openId) : undefined;

  useEffect(() => {
    if (!openId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenId(null);
    };
    window.addEventListener("keydown", onKey);
    document.body.classList.add("sheet-open");
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove("sheet-open");
    };
  }, [openId]);

  const lane = (id: string) => graphNodes.filter((node) => node.lane === id);
  const href = (path: string) => `${base}${path}`;

  const renderNode = (node: GraphNode) => {
    const status = statuses[node.id];
    return (
      <li key={node.id} className={`map-node-item kind-${node.kind}`}>
        <button
          type="button"
          className={`map-node is-${status} kind-${node.kind}`}
          onClick={() => setOpenId(node.id)}
          aria-label={`${node.title}. ${STATUS_LABEL[status]}`}
          aria-haspopup="dialog"
        >
          <span className="map-node-icon"><StatusGlyph status={status} kind={node.kind} /></span>
          <span className="map-node-label">{node.short}</span>
        </button>
      </li>
    );
  };

  const sheetBody = () => {
    if (!opened) return null;
    const status = statuses[opened.id];
    const record = player.progress.nodes[opened.id];
    const missing = opened.prerequisites.filter((id) => !["completed", "needs_refresh"].includes(statuses[id]));
    const quizSize = nodeQuiz(opened).length;
    const canStart = status === "available" || status === "completed" || status === "needs_refresh";
    const stale = record && isNodeStale(player.progress, opened.id, now);
    return (
      <>
        <header className="sheet-head">
          <span className={`sheet-badge is-${status}`}>{STATUS_LABEL[status]}</span>
          <h2 id="node-sheet-title">{opened.title}</h2>
          <p>{opened.summary}</p>
        </header>

        <ul className="sheet-skills" aria-label="Навыки узла">
          {opened.skills.map((skill) => <li key={skill}>{skill}</li>)}
        </ul>

        {record && (
          <p className="sheet-note">
            Лучший результат: {Math.round(record.bestRatio * 100)}% · попыток: {record.attempts}
            {stale ? <> · прошло больше {REFRESH_AFTER_DAYS} дней, пора освежить (<Currency kind="lumens" amount={ECONOMY.node.refreshLumens} sign />)</> : null}
          </p>
        )}

        {status === "paywalled" && (
          <div className="sheet-lock">
            <strong>{FEATURE_LABELS.intensive_full_graph.title}</strong>
            <p>{FEATURE_LABELS.intensive_full_graph.text} Доступно по подписке на интенсив.</p>
            <a className="primary-button" href={href("max/")}>Как получить доступ <span>→</span></a>
          </div>
        )}

        {status === "locked" && (
          <div className="sheet-lock">
            <strong>Сначала пройди</strong>
            <p>{missing.map((id) => graphNodeById.get(id)?.title ?? id).join(", ")}</p>
          </div>
        )}

        {status !== "paywalled" && (
          <nav className="sheet-links" aria-label="Материалы узла">
            {opened.topicSlug && <a href={href(`learn/${opened.topicSlug}/`)}>Теория <span>→</span></a>}
            {opened.presentationSlug && <a href={href(`presentations/${opened.presentationSlug}/`)}>Слайды <span>→</span></a>}
            {opened.topicSlug && boardTasksForTopic(opened.topicSlug).slice(0, 1).map((task) => <a key={task.id} href={href(boardTaskHref(task.id))}>Решить на доске <span>→</span></a>)}
            {opened.testId
              ? <a href={href(`practice/test/${opened.testId}/`)}>Тематический тест <span>→</span></a>
              : opened.trainerHref && <a href={href(opened.trainerHref)}>Тренажёр <span>→</span></a>}
          </nav>
        )}

        {canStart && (
          <a className="primary-button sheet-start" href={href(`practice/node/${opened.id}/`)}>
            {status === "completed" ? "Пройти зачёт ещё раз" : status === "needs_refresh" ? "Освежить узел" : opened.kind === "skill" ? "Пройти зачёт узла" : "Начать контрольный узел"}
            <span>→</span>
          </a>
        )}
        {canStart && (
          <p className="sheet-note">{quizSize} вопросов · для зачёта нужно не меньше 70% верных ответов.</p>
        )}
      </>
    );
  };

  return (
    <div className="intensive-map">
      <section className="map-summary" aria-label="Прогресс подготовки">
        <div className="map-summary-main">
          <p className="eyebrow">Карта подготовки к ОГЭ</p>
          <h1>Твой маршрут</h1>
          <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={summary.total} aria-valuenow={summary.done} aria-label="Пройдено узлов">
            <i style={{ width: `${summary.ratio * 100}%` }} />
          </div>
          <p className="map-summary-text">Пройдено узлов: <b>{summary.done}</b> из {summary.total}</p>
        </div>
        {next && (
          <button type="button" className="map-next" onClick={() => setOpenId(next.id)}>
            <span>{statuses[next.id] === "needs_refresh" ? "Освежить" : "Следующий шаг"}</span>
            <b>{next.title}</b>
          </button>
        )}
      </section>

      <p className={`map-banner ${config.intensiveOpenBeta ? "is-beta" : "is-paywall"}`} role="note">
        {config.intensiveOpenBeta
          ? "Открытое тестирование: сейчас все ветки доступны бесплатно. Позже после «Фундамента» ветки откроются по подписке на интенсив — прогресс сохранится."
          : "Режим предпросмотра платного доступа: бесплатно открыт только «Фундамент»."}
      </p>

      <ol className="map-lane map-foundation" aria-label={graphLanes[0].title}>
        <li className="map-lane-title"><b>{graphLanes[0].accent}</b><span>{graphLanes[0].title}</span></li>
        <li className="map-lane-nodes">
          <ul>{lane("foundation").map(renderNode)}</ul>
        </li>
      </ol>

      <div className="map-trunk" aria-hidden="true" />

      <div className="map-branches">
        {graphLanes.slice(1, 4).map((item) => (
          <section key={item.id} className={`map-lane lane-${item.id}`} aria-label={item.title}>
            <h2 className="map-lane-heading"><b>{item.accent}</b><span>{item.title}</span></h2>
            <ul className="map-chain">{lane(item.id).map(renderNode)}</ul>
          </section>
        ))}
      </div>

      <div className="map-trunk" aria-hidden="true" />

      <ul className="map-final">{lane("final").map(renderNode)}</ul>

      {opened && (
        <div className="node-sheet-layer">
          <button type="button" className="node-sheet-backdrop" aria-label="Закрыть" onClick={() => setOpenId(null)} />
          <div className="node-sheet" role="dialog" aria-modal="true" aria-labelledby="node-sheet-title">
            <button type="button" className="node-sheet-close" aria-label="Закрыть" onClick={() => setOpenId(null)}>×</button>
            {sheetBody()}
          </div>
        </div>
      )}
    </div>
  );
}
