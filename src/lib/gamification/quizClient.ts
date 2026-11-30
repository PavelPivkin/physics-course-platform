import type { AvatarConfig } from "../../types/gamification.ts";

/** Клиентская часть живых квиз-комнат: типы сообщений, чистый reducer состояния и тонкая обёртка над WebSocket. */

export type QuizMode = "blitz" | "coop";

export interface QuizPlayer {
  id: string;
  name: string;
  avatar: Partial<AvatarConfig>;
  score: number;
  correct: number;
  connected: boolean;
}

export interface QuizQuestionView {
  id: string;
  skill: string;
  prompt: string;
  formula: string | null;
  options: string[];
}

export interface QuizRevealResult {
  playerId: string;
  choice: number | null;
  correct: boolean;
  points: number;
}

export interface QuizState {
  phase: "idle" | "lobby" | "question" | "reveal" | "finished";
  code: string;
  mode: QuizMode;
  you: string;
  hostId: string;
  players: QuizPlayer[];
  index: number;
  total: number;
  seconds: number;
  /** Локальное время получения вопроса: от него считаем обратный отсчёт, не полагаясь на часы сервера. */
  receivedAt: number;
  question: QuizQuestionView | null;
  answered: string[];
  myChoice: number | null;
  reveal: { answer: number; explanation: string; results: QuizRevealResult[]; teamCorrect: number } | null;
  ranking: QuizPlayer[];
  error: string;
}

export const initialQuizState: QuizState = {
  phase: "idle",
  code: "",
  mode: "blitz",
  you: "",
  hostId: "",
  players: [],
  index: 0,
  total: 0,
  seconds: 20,
  receivedAt: 0,
  question: null,
  answered: [],
  myChoice: null,
  reveal: null,
  ranking: [],
  error: "",
};

type ServerMessage = { type: string } & Record<string, any>;

/** Применяет сообщение сервера к состоянию. Функция чистая, поэтому легко проверяется тестами. */
export function reduceQuiz(state: QuizState, message: ServerMessage, now: number): QuizState {
  switch (message.type) {
    case "quiz:joined":
      return {
        ...initialQuizState,
        phase: "lobby",
        code: message.code,
        mode: message.mode,
        you: message.you,
        hostId: message.hostId,
        players: message.players,
      };
    case "quiz:lobby":
      return { ...state, phase: "lobby", hostId: message.hostId, players: message.players };
    case "quiz:presence":
      return { ...state, hostId: message.hostId, players: message.players };
    case "quiz:question":
      return {
        ...state,
        phase: "question",
        index: message.index,
        total: message.total,
        seconds: message.seconds,
        receivedAt: now,
        question: message.question,
        answered: [],
        myChoice: null,
        reveal: null,
      };
    case "quiz:answered":
      return state.answered.includes(message.playerId) ? state : { ...state, answered: [...state.answered, message.playerId] };
    case "quiz:reveal":
      return {
        ...state,
        phase: "reveal",
        players: message.players,
        reveal: { answer: message.answer, explanation: message.explanation, results: message.results, teamCorrect: message.teamCorrect },
      };
    case "quiz:finished":
      return { ...state, phase: "finished", ranking: message.ranking, total: message.total };
    case "quiz:error":
      return { ...state, error: String(message.message ?? "Ошибка комнаты") };
    default:
      return state;
  }
}

/** Секунд до конца вопроса (не меньше нуля). */
export function secondsLeft(state: QuizState, now: number): number {
  if (state.phase !== "question") return 0;
  return Math.max(0, Math.ceil((state.seconds * 1000 - (now - state.receivedAt)) / 1000));
}

export type QuizListener = (message: ServerMessage) => void;

export class QuizConnection {
  private socket: WebSocket | null = null;
  private readonly onMessage: QuizListener;
  private readonly onClose: (reason: string) => void;

  constructor(onMessage: QuizListener, onClose: (reason: string) => void) {
    this.onMessage = onMessage;
    this.onClose = onClose;
  }

  /** Открывает соединение и вызывает `ready`, когда можно отправлять команды. */
  open(url: string, ready: () => void): boolean {
    if (!/^wss?:\/\//i.test(url)) {
      this.onClose("Укажите адрес сервера комнат в формате ws:// или wss://");
      return false;
    }
    this.close();
    try {
      this.socket = new WebSocket(url);
    } catch {
      this.onClose("Не удалось открыть соединение с сервером комнат");
      return false;
    }
    this.socket.addEventListener("open", ready);
    this.socket.addEventListener("message", (event) => {
      try {
        this.onMessage(JSON.parse(String(event.data)));
      } catch {
        // Некорректное сообщение сервера игнорируем.
      }
    });
    this.socket.addEventListener("error", () => this.onClose("Сервер комнат недоступен. Проверьте адрес и запуск `npm run signal`."));
    this.socket.addEventListener("close", () => this.onClose(""));
    return true;
  }

  send(payload: Record<string, unknown>) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(payload));
  }

  close() {
    this.socket?.close();
    this.socket = null;
  }
}
