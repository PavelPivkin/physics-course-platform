import { useEffect, useRef, useState, type CSSProperties } from "react";
import type {
  BoardEmbedActivation,
  BoardEmbedCapability,
  BoardEmbedChrome,
} from "../scripts/physics/embed-config";
import { buildPhysicsBoardEmbedUrl } from "../scripts/physics/embed-url";

type PhysicsBoardEmbedSource =
  | { scene: string; taskId?: never; boardId?: never }
  | { scene?: never; taskId: string; boardId?: never }
  | { scene?: never; taskId?: never; boardId: string };

export type PhysicsBoardEmbedProps = PhysicsBoardEmbedSource & {
  frameId?: string;
  capabilities?: BoardEmbedCapability[];
  chrome?: BoardEmbedChrome;
  title?: string;
  height?: string;
  loading?: "lazy" | "eager";
  activation?: BoardEmbedActivation;
  className?: string;
};

export default function PhysicsBoardEmbed({
  scene,
  taskId,
  boardId,
  frameId,
  capabilities = ["panZoom", "select"],
  chrome = "compact",
  title = "Интерактивная физическая доска",
  height = "32rem",
  loading = "lazy",
  activation = "visible",
  className = "",
}: PhysicsBoardEmbedProps) {
  const src = buildPhysicsBoardEmbedUrl({ baseUrl: import.meta.env.BASE_URL, scene, taskId, boardId, frameId, capabilities, chrome });
  const containerRef = useRef<HTMLDivElement>(null);
  const [isActive, setIsActive] = useState(activation === "immediate");

  useEffect(() => {
    if (activation === "immediate") {
      setIsActive(true);
      return;
    }
    if (isActive) return;
    const container = containerRef.current;
    if (!container || !("IntersectionObserver" in window)) {
      setIsActive(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setIsActive(true);
      observer.disconnect();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [activation, isActive]);

  const style: CSSProperties = { width: "100%", height, minHeight: "18rem", overflow: "hidden", border: "1px solid rgb(99 155 242 / 22%)", borderRadius: ".5rem", background: "#0d2239" };
  return (
    <div ref={containerRef} className={`physics-board-embed ${className}`.trim()} style={style}>
      {isActive ? <iframe src={src} title={title} loading={loading} allow="fullscreen" referrerPolicy="same-origin" style={{ display: "block", width: "100%", height: "100%", border: 0 }} /> : null}
    </div>
  );
}
