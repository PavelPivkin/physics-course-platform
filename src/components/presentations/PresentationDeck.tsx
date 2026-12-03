import ReactKatex from "react-katex";
import type { PresentationDeck as Deck, PresentationSlide, SlideDiagram } from "../../data/presentations";
import { questionById } from "../../data/questionBank";
import { testById } from "../../data/tests";
import type { ClozeQuestion } from "../../types/assessment";
import "reveal.js/dist/reveal.css";
import "katex/dist/katex.min.css";
import "./presentation.css";

const { BlockMath } = ReactKatex;

function Diagram({ kind }: { kind: SlideDiagram }) {
  if (kind === "vectors") return <svg className="slide-diagram" viewBox="0 0 700 260" aria-label="Сложение противоположных векторов"><defs><marker id="slide-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" /></marker></defs><line className="accent" x1="350" y1="85" x2="610" y2="85" markerEnd="url(#slide-arrow)"/><line className="blue" x1="350" y1="170" x2="80" y2="170" markerEnd="url(#slide-arrow)"/><text x="455" y="60">+7 Н</text><text x="165" y="215">−3 Н</text></svg>;
  if (kind === "powers") return <div className="power-steps"><span>3 · 2</span><i>×</i><span>10⁴ · 10⁻²</span><i>=</i><strong>6 · 10²</strong></div>;
  if (kind === "si") return <svg className="slide-diagram" viewBox="0 0 700 250"><rect x="70" y="65" width="220" height="110"/><rect className="accent-fill" x="410" y="65" width="220" height="110"/><text x="125" y="130">см²</text><path className="blue" d="M300 120 H390"/><text x="448" y="130">м²</text><text x="268" y="92">× 10⁻⁴</text></svg>;
  if (kind === "particles") return <svg className="slide-diagram particles" viewBox="0 0 700 260">{[[90,70],[180,125],[285,65],[390,150],[510,75],[600,150],[235,205],[455,215]].map(([x,y],i)=><g key={i}><circle cx={x} cy={y} r="15"/><path d={`M${x-34} ${y+8} q17 -22 34 0 t34 0`}/></g>)}</svg>;
  if (kind === "heating") return <svg className="slide-diagram" viewBox="0 0 700 300"><line x1="75" y1="245" x2="650" y2="245"/><line x1="75" y1="245" x2="75" y2="35"/><polyline className="accent" points="85,225 270,125 465,125 625,45"/><text x="315" y="105">плавление</text><text x="635" y="275">t</text><text x="45" y="42">T</text></svg>;
  if (kind === "balance") return <svg className="slide-diagram" viewBox="0 0 700 270"><path className="blue" d="M350 55 V220 M160 220 H540 M205 220 L145 110 H265 Z M495 220 L435 110 H555 Z"/><circle className="accent-fill" cx="350" cy="55" r="17"/><text x="160" y="95">Q отдано</text><text x="450" y="95">Q получено</text></svg>;
  if (kind === "friction") return <svg className="slide-diagram" viewBox="0 0 700 270"><defs><marker id="friction-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" /></marker></defs><line x1="60" y1="220" x2="650" y2="220"/><rect x="270" y="125" width="170" height="95"/><line className="accent" x1="355" y1="95" x2="590" y2="95" markerEnd="url(#friction-arrow)"/><line className="blue" x1="355" y1="170" x2="120" y2="170" markerEnd="url(#friction-arrow)"/><text x="470" y="72">v</text><text x="135" y="150">Fтр</text></svg>;
  if (kind === "evaporation") return <svg className="slide-diagram" viewBox="0 0 700 360" role="img" aria-label="Молекулы покидают поверхность жидкости"><defs><marker id="evaporation-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" /></marker></defs><path className="liquid-fill" d="M70 205 Q145 185 220 205 T370 205 T520 205 T650 205 V325 H70 Z"/><path className="blue" d="M70 205 Q145 185 220 205 T370 205 T520 205 T650 205"/><g className="liquid-particles">{[[115,245],[185,285],[260,235],[335,290],[415,245],[500,295],[585,245]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="13"/>)}</g><g className="vapor-particles">{[[160,145],[310,105],[485,135],[575,65]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="11"/>)}</g><path className="accent" d="M250 220 C250 165 285 155 305 120" markerEnd="url(#evaporation-arrow)"/><path className="accent" d="M500 215 C510 155 555 145 570 85" markerEnd="url(#evaporation-arrow)"/><text x="80" y="345">жидкость</text><text x="535" y="42">пар</text></svg>;
  if (kind === "condensation") return <svg className="slide-diagram" viewBox="0 0 700 360" role="img" aria-label="Конденсация пара на холодной поверхности"><defs><marker id="condensation-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" /></marker></defs><rect className="cold-surface" x="500" y="45" width="90" height="270" rx="16"/><g className="vapor-particles">{[[100,80],[180,165],[120,270],[295,95],[350,225]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="11"/>)}</g><path className="blue" d="M130 85 C240 70 365 90 465 120" markerEnd="url(#condensation-arrow)"/><path className="blue" d="M195 170 C285 170 380 185 465 200" markerEnd="url(#condensation-arrow)"/><path className="blue" d="M145 275 C260 300 365 285 465 260" markerEnd="url(#condensation-arrow)"/><path className="droplet accent-fill" d="M525 130 C525 105 545 90 545 72 C545 90 565 105 565 130 A20 20 0 1 1 525 130Z"/><path className="droplet accent-fill" d="M520 235 C520 213 538 198 538 182 C538 198 556 213 556 235 A18 18 0 1 1 520 235Z"/><text x="472" y="342">холодная поверхность</text></svg>;
  if (kind === "saturation") return <svg className="slide-diagram" viewBox="0 0 700 360" role="img" aria-label="Динамическое равновесие насыщенного пара"><defs><marker id="saturation-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" /></marker></defs><rect x="95" y="35" width="510" height="290" rx="18"/><path className="liquid-fill" d="M96 225 H604 V324 H96 Z"/><line className="blue" x1="96" y1="225" x2="604" y2="225"/><g className="vapor-particles">{[[160,85],[245,145],[350,80],[445,150],[540,85]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="11"/>)}</g><path className="accent" d="M250 245 V145" markerEnd="url(#saturation-arrow)"/><path className="blue" d="M455 125 V225" markerEnd="url(#saturation-arrow)"/><text x="150" y="55">испарение</text><text x="430" y="55">конденсация</text></svg>;
  if (kind === "humidity") return <svg className="slide-diagram" viewBox="0 0 700 360" role="img" aria-label="Фактическое и максимально возможное содержание водяного пара"><rect x="90" y="45" width="520" height="270" rx="18"/><line className="capacity-line" x1="115" y1="105" x2="585" y2="105"/><g className="vapor-particles">{[[145,265],[220,210],[300,270],[380,205],[465,265],[540,210]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="15"/>)}</g><g className="capacity-particles">{[[145,145],[220,105],[300,155],[380,105],[465,150],[540,105]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r="12"/>)}</g><text x="120" y="350">водяной пар</text><text x="365" y="82">уровень насыщения</text></svg>;
  if (kind === "dew-point") return <svg className="slide-diagram" viewBox="0 0 700 360" role="img" aria-label="При охлаждении воздух достигает точки росы"><defs><marker id="cooling-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" /></marker></defs><line className="blue" x1="95" y1="285" x2="610" y2="285"/><polyline className="accent" points="110,85 220,120 330,165 440,220 555,285"/><line className="capacity-line" x1="555" y1="55" x2="555" y2="305"/><path className="blue" d="M180 55 H500" markerEnd="url(#cooling-arrow)"/><text x="90" y="325">теплее</text><text x="520" y="325">холоднее</text><text x="445" y="255">точка росы</text><g className="droplets">{[[585,95],[615,145],[590,205]].map(([x,y],i)=><path key={i} className="accent-fill" d={`M${x-12} ${y} C${x-12} ${y-14} ${x} ${y-24} ${x} ${y-36} C${x} ${y-24} ${x+12} ${y-14} ${x+12} ${y} A12 12 0 1 1 ${x-12} ${y}Z`}/>)}</g></svg>;
  if (kind === "boiling") return <svg className="slide-diagram" viewBox="0 0 700 380" role="img" aria-label="Пузырьки пара образуются во всём объёме жидкости"><path d="M160 55 V315 Q160 340 185 340 H515 Q540 340 540 315 V55"/><path className="liquid-fill" d="M162 145 H538 V315 Q538 338 515 338 H185 Q162 338 162 315 Z"/><line className="blue" x1="162" y1="145" x2="538" y2="145"/><g className="boiling-bubbles">{[[230,280,20],[315,235,28],[430,275,18],[490,205,25],[255,180,16],[380,155,22]].map(([x,y,r],i)=><circle key={i} cx={x} cy={y} r={r}/>)}</g><path className="accent" d="M200 360 H500"/><path className="heat-wave" d="M230 375 q20 -28 40 0 M330 375 q20 -28 40 0 M430 375 q20 -28 40 0"/><text x="245" y="105">пузырьки пара</text></svg>;
  if (kind === "boiling-graph") return <svg className="slide-diagram" viewBox="0 0 700 360" role="img" aria-label="График температуры при нагревании и кипении"><line x1="85" y1="300" x2="640" y2="300"/><line x1="85" y1="300" x2="85" y2="40"/><polyline className="accent" points="100,270 350,105 610,105"/><line className="capacity-line" x1="85" y1="105" x2="630" y2="105"/><text x="40" y="55">T</text><text x="625" y="335">t</text><text x="385" y="82">кипение</text><text x="105" y="255">нагревание</text></svg>;
  if (kind === "pressure-boiling") return <svg className="slide-diagram" viewBox="0 0 700 360" role="img" aria-label="Внешнее давление действует на поверхность жидкости"><defs><marker id="pressure-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" /></marker></defs><path d="M145 85 V300 H555 V85"/><path className="liquid-fill" d="M147 180 H553 V298 H147 Z"/><line className="blue" x1="147" y1="180" x2="553" y2="180"/><path className="accent" d="M230 45 V145" markerEnd="url(#pressure-arrow)"/><path className="accent" d="M350 45 V145" markerEnd="url(#pressure-arrow)"/><path className="accent" d="M470 45 V145" markerEnd="url(#pressure-arrow)"/><circle className="boiling-bubble" cx="350" cy="245" r="42"/><path className="blue" d="M350 245 V185" markerEnd="url(#pressure-arrow)"/><text x="225" y="28">внешнее давление</text><text x="305" y="255">пар</text></svg>;
  return <svg className="slide-diagram" viewBox="0 0 700 300"><defs><marker id="forces-arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" /></marker></defs><line x1="65" y1="245" x2="640" y2="245"/><rect x="275" y="145" width="150" height="100"/><line className="blue" x1="350" y1="145" x2="350" y2="55" markerEnd="url(#forces-arrow)"/><line className="accent" x1="350" y1="245" x2="350" y2="295" markerEnd="url(#forces-arrow)"/><line className="blue" x1="275" y1="190" x2="120" y2="190" markerEnd="url(#forces-arrow)"/><line className="accent" x1="425" y1="175" x2="595" y2="110" markerEnd="url(#forces-arrow)"/><text x="370" y="65">N</text><text x="365" y="288">mg</text><text x="125" y="175">Fтр</text></svg>;
}

/** Слайд с пропусками: режим ведущего раскрывает термины, режим самопроверки записывает попытку. */
function ClozeSlide({ question, slug }: { question: ClozeQuestion; slug: string }) {
  const labels = new Map(question.terms.map((term) => [term.id, term.label]));
  const blankOf = (id: string) => question.blanks.find((blank) => blank.id === id);
  return (
    <div className="slide-cloze" data-cloze data-cloze-mode="presenter" data-deck={slug}>
      <script type="application/json" data-cloze-question dangerouslySetInnerHTML={{ __html: JSON.stringify(question) }} />
      <div className="cloze-modes" role="group" aria-label="Режим задания">
        <button type="button" data-cloze-set="presenter" aria-pressed="true">Режим ведущего</button>
        <button type="button" data-cloze-set="self" aria-pressed="false">Самостоятельно</button>
      </div>
      <p className="slide-cloze-text">
        {question.parts.map((part, index) => {
          if (typeof part === "string") return <span key={index}>{part}</span>;
          const blank = blankOf(part.blank);
          if (!blank) return null;
          return (
            <span className="cloze-blank" key={index} data-blank-id={blank.id}>
              <button type="button" className="cloze-reveal" data-cloze-reveal data-label={labels.get(blank.correct)} aria-label="Раскрыть термин">_____</button>
              <select className="cloze-pick" data-cloze-pick aria-label="Пропущенный термин">
                <option value="">выберите…</option>
                {(blank.choices ?? question.terms.map((term) => term.id)).map((termId) => (
                  <option key={termId} value={termId}>{labels.get(termId)}</option>
                ))}
              </select>
            </span>
          );
        })}
      </p>
      <div className="cloze-controls">
        <button type="button" data-cloze-next>Раскрыть следующий</button>
        <button type="button" data-cloze-check>Проверить</button>
        <button type="button" data-cloze-reset>Сначала</button>
      </div>
      <p className="cloze-result" data-cloze-result aria-live="polite"></p>
    </div>
  );
}

type RenderSlide = PresentationSlide & { testHref?: string };

export default function PresentationDeck({ deck }: { deck: Deck }) {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
  const test = deck.testId ? testById.get(deck.testId) : undefined;
  // Тематический тест — последний слайд лекции: тот же testId, что в теории и в карточке Интенсива.
  const slides: RenderSlide[] = test
    ? [...deck.slides, { kicker: "Проверь себя", title: test.title, body: "Тематический тест по теме лекции: ядро вопросов и часть, которая меняется от раза к разу.", testHref: `${base}practice/test/${test.id}/`, teacherNote: "Тот же тест открывается в конце теории и в карточке Интенсива." }]
    : deck.slides;
  return (
    <div className="presentation-stage" data-presentation-stage>
      <nav className="presentation-toolbar" aria-label="Инструменты презентации">
        <button type="button" data-presentation-action="fullscreen" aria-label="На полный экран" aria-pressed="false" title="На полный экран (F)">
          <svg className="toolbar-icon toolbar-icon-expand" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5" /></svg>
          <svg className="toolbar-icon toolbar-icon-collapse" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8H3V3M16 8h5V3M8 16H3v5M16 16h5v5" /></svg>
        </button>
        <button type="button" data-presentation-action="overview" aria-label="Обзор слайдов" aria-pressed="false" title="Обзор слайдов (O)">
          <svg className="toolbar-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="7" height="6" rx="1"/><rect x="14" y="4" width="7" height="6" rx="1"/><rect x="3" y="14" width="7" height="6" rx="1"/><rect x="14" y="14" width="7" height="6" rx="1"/></svg>
        </button>
        <button type="button" data-presentation-action="notes" aria-label="Заметки" aria-pressed="false" title="Заметки (S)">
          <svg className="toolbar-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10l-5 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M7 8h10M7 12h7"/></svg>
        </button>
      </nav>

      <div className="presentation-workspace">
        <aside className="presentation-overview-panel" aria-label="Список слайдов" aria-hidden="true">
          <div className="presentation-overview-heading">Слайды</div>
          <div className="presentation-overview-list">
            {slides.map((slide, index) => (
              <button
                type="button"
                className="presentation-thumbnail"
                data-slide-index={index}
                aria-label={`Перейти к слайду ${index + 1}: ${slide.title}`}
                aria-current={index === 0 ? "true" : undefined}
                key={`${deck.slug}-thumbnail-${index}`}
              >
                <span className="presentation-thumbnail-number">{String(index + 1).padStart(2, "0")}</span>
                <span className="presentation-thumbnail-kicker">{slide.kicker || deck.module}</span>
                <strong>{slide.title}</strong>
              </button>
            ))}
          </div>
        </aside>

        <div className="presentation-main">
          <div className="reveal physics-reveal">
            <div className="slides">
              {slides.map((slide, index) => (
                <section key={`${deck.slug}-${index}`} data-auto-animate>
                  <div className="slide-index">{String(index + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")}</div>
                  {slide.kicker && <p className="slide-kicker">{slide.kicker}</p>}
                  <h2>{slide.title}</h2>
                  {slide.clozeQuestionId && (() => {
                    const question = questionById.get(slide.clozeQuestionId);
                    return question?.kind === "cloze" ? <ClozeSlide question={question} slug={deck.slug} /> : null;
                  })()}
                  {slide.testHref && (
                    <div className="slide-test-link">
                      <a className="primary-button" href={slide.testHref}>Пройти тест <span>→</span></a>
                    </div>
                  )}
                  <div className={slide.diagram ? "slide-grid" : "slide-single"}>
                    <div>
                      {slide.body && <p className="slide-body">{slide.body}</p>}
                      {slide.bullets && <ul>{slide.bullets.map((bullet) => <li className="fragment" key={bullet}>{bullet}</li>)}</ul>}
                      {slide.formula && <div className="slide-formula"><BlockMath math={slide.formula} /></div>}
                      {slide.answer && <div className="slide-answer fragment"><span>Ответ / вывод</span><strong>{slide.answer}</strong></div>}
                    </div>
                    {slide.diagram && <Diagram kind={slide.diagram} />}
                  </div>
                  {slide.teacherNote && <aside className="notes">{slide.teacherNote}</aside>}
                </section>
              ))}
            </div>
          </div>

          <aside className="presentation-notes-panel" aria-label="Заметки к текущему слайду" aria-hidden="true">
            <div className="presentation-notes-heading">Заметки · слайд <span data-notes-index>1</span></div>
            <p data-notes-text>Заметки к этому слайду не добавлены.</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
