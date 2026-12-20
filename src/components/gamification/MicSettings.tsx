import { useEffect, useRef, useState } from "react";
import { levelToDb, type GateState } from "../../scripts/physics/noise-gate-core.ts";
import { PIPELINE_LABEL, type MicPipeline } from "../../scripts/physics/mic-pipeline.ts";
import type { AudioSettings, NoiseMode } from "../../scripts/physics/audio-settings.ts";

const MODES: Array<{ id: NoiseMode; label: string; hint: string }> = [
  { id: "off", label: "Выключено", hint: "Только шумоподавление браузера. Подходит, если вы в тихой комнате и в хорошей гарнитуре." },
  { id: "standard", label: "Стандартное", hint: "Порог по уровню: тихая речь и звуки за стенкой не передаются. Почти не нагружает устройство." },
  { id: "strong", label: "Сильное", hint: "Нейросеть RNNoise убирает постоянный шум, плюс порог по уровню. Чуть заметнее нагружает слабые телефоны." },
];

/** Диапазон шкалы индикатора: от тишины до полной громкости. */
const percent = (db: number) => Math.max(0, Math.min(100, ((db + 80) / 80) * 100));

interface Props {
  open: boolean;
  onClose: () => void;
  settings: AudioSettings;
  onChange: (next: AudioSettings) => void;
  /** Работающий микрофон: без него индикатор и калибровка недоступны. */
  pipeline: MicPipeline | null;
  getLevel: () => number;
}

/** Настройки микрофона: шумоподавление, чувствительность, устройство, «говорить по кнопке». Одни и те же для P2P и групп. */
export default function MicSettings({ open, onClose, settings, onChange, pipeline, getLevel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [meter, setMeter] = useState<{ db: number; gate: GateState | null }>({ db: -100, gate: null });
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationNote, setCalibrationNote] = useState("");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    navigator.mediaDevices?.enumerateDevices?.().then((list) => { if (!cancelled) setDevices(list.filter((item) => item.kind === "audioinput")); }).catch(() => {});
    const timer = window.setInterval(() => setMeter({ db: levelToDb(getLevel()), gate: pipeline?.gateState() ?? null }), 100);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [open, pipeline, getLevel]);

  const calibrate = async () => {
    if (!pipeline || calibrating) return;
    setCalibrating(true); setCalibrationNote("Помолчите пару секунд: измеряем фоновый шум…");
    try {
      const threshold = await pipeline.calibrate();
      if (threshold === null) setCalibrationNote("Замеров слишком мало. Попробуйте ещё раз.");
      else { onChange({ ...settings, sensitivityDb: Math.round(threshold) }); setCalibrationNote(`Готово: порог ${Math.round(threshold)} дБ. Тише этого уровня звук не передаётся.`); }
    } finally { setCalibrating(false); }
  };

  const manual = settings.sensitivityDb !== null;
  const active = pipeline ? `${PIPELINE_LABEL[pipeline.kind]}${pipeline.fallback ? " (запасной режим)" : ""}` : "";
  const gated = settings.noiseMode !== "off";
  return (
    <dialog ref={dialog} className="modal" onClose={onClose} aria-labelledby="mic-settings-title">
      <div className="modal-box max-w-lg">
        <h2 id="mic-settings-title" className="text-lg font-semibold">Настройки микрофона</h2>
        <div className="mt-4 grid gap-4">
          <fieldset className="fieldset">
            <legend className="fieldset-legend">Шумоподавление</legend>
            <select className="select w-full" value={settings.noiseMode} onChange={(event) => onChange({ ...settings, noiseMode: event.target.value as NoiseMode })}>
              {MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
            </select>
            <p className="label whitespace-normal">{MODES.find((mode) => mode.id === settings.noiseMode)?.hint}</p>
            {active && <p className="label whitespace-normal" role="status">Сейчас работает: {active}.{pipeline?.fallback ? ` Причина: ${pipeline.fallback}.` : ""}</p>}
          </fieldset>

          {gated && (
            <fieldset className="fieldset">
              <legend className="fieldset-legend">Чувствительность</legend>
              <label className="label cursor-pointer justify-start gap-3">
                <input type="checkbox" className="toggle" checked={!manual} onChange={(event) => onChange({ ...settings, sensitivityDb: event.target.checked ? null : Math.round(meter.gate?.openDb ?? -45) })} />
                <span>Подбирать автоматически</span>
              </label>
              {manual && <input type="range" className="range range-sm w-full" min={-80} max={-10} step={1} value={settings.sensitivityDb ?? -45} aria-label="Порог чувствительности, дБ" onChange={(event) => onChange({ ...settings, sensitivityDb: Number(event.target.value) })} />}
              {manual && <p className="label">Порог: {settings.sensitivityDb} дБ. Выше значение — меньше посторонних звуков, но тихая речь может обрезаться.</p>}
              <div className="mt-1 grid gap-1">
                <progress className="progress w-full" value={pipeline ? percent(meter.db) : 0} max={100} aria-label="Уровень микрофона" />
                <p className="label whitespace-normal">{pipeline ? `Уровень ${Math.round(meter.db)} дБ${meter.gate ? ` · порог ${Math.round(meter.gate.openDb)} дБ · ${meter.gate.open ? "канал открыт" : "канал закрыт"}` : ""}` : "Включите микрофон, чтобы увидеть уровень и откалибровать порог."}</p>
              </div>
              <button type="button" className="btn btn-sm w-fit" disabled={!pipeline || calibrating} onClick={calibrate}>{calibrating ? "Измеряем…" : "Откалибровать по тишине"}</button>
              {calibrationNote && <p className="label whitespace-normal" role="status">{calibrationNote}</p>}
            </fieldset>
          )}

          <fieldset className="fieldset">
            <legend className="fieldset-legend">Микрофон</legend>
            <select className="select w-full" value={settings.deviceId} onChange={(event) => onChange({ ...settings, deviceId: event.target.value })}>
              <option value="">По умолчанию</option>
              {devices.filter((item) => item.deviceId && item.deviceId !== "default").map((item, index) => <option key={item.deviceId} value={item.deviceId}>{item.label || `Микрофон ${index + 1}`}</option>)}
            </select>
          </fieldset>

          <label className="label cursor-pointer justify-start gap-3 whitespace-normal">
            <input type="checkbox" className="toggle" checked={settings.pushToTalk} onChange={(event) => onChange({ ...settings, pushToTalk: event.target.checked })} />
            <span>Говорить по кнопке: микрофон передаёт звук, пока удерживается кнопка или клавиша V</span>
          </label>
        </div>
        <div className="modal-action">
          <button type="button" className="btn" onClick={onClose}>Готово</button>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop"><button aria-label="Закрыть">Закрыть</button></form>
    </dialog>
  );
}
