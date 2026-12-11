import { isCreatorRole } from "../account/roles.ts";
import { getAccount } from "../gamification/account.ts";
import { createTaskDocument, withItemSolutionTemplate } from "../../scripts/physics/task-scenes.ts";
import type { BoardDocument } from "../../scripts/physics/scene-storage.ts";
import type { BankItem } from "../bank/types.ts";
import type { ApiClient } from "../gamification/api.ts";
import type { TaskPlacementMode } from "../../scripts/physics/task-scenes.ts";

export interface BankEditSession {
  item: BankItem;
  scene: BoardDocument;
  api: ApiClient;
  save(document: BoardDocument): Promise<BankItem>;
  reset(): Promise<BoardDocument>;
  preview(mode: TaskPlacementMode): BoardDocument;
  /** Сцена из банка → сцена правки: гарантирует шаблон решения. */
  prepare(document: BoardDocument): BoardDocument;
}

const draftKey = (id: string) => `physics-bank-scene-draft:${id}`;

export async function openBankEdit(itemId: string, status: (text: string) => void): Promise<BankEditSession> {
  const account = getAccount();
  await account.init();
  const me = account.getState().me;
  if (!isCreatorRole(me?.realRole ?? me?.role)) throw new Error("Править банк может только автор. Войдите в аккаунт с ролью creator.");
  const api = account.client;
  if (!api) throw new Error("Для правки банка нужен вход и запущенный API.");
  const { item } = await api.bankItem(itemId);
  /** В сцене всегда есть шаблон решения; пустой заполняется готовым решением из банка. */
  const withSolution = (document: BoardDocument): BoardDocument => ({ ...document, objects: withItemSolutionTemplate(document.objects, item) });
  let scene = (await api.bankScene(itemId)).scene;
  if (!scene) {
    scene = createTaskDocument(itemId, { preserveIds: true, statement: item.statement, title: item.title, sceneKind: item.sceneKind });
    status("Сцена собрана из шаблона. Сохраните её в банк, когда рисунок будет точным.");
  } else {
    status("Редактируете эталонную сцену задачи");
  }
  try {
    const raw = localStorage.getItem(draftKey(itemId));
    if (raw) {
      // Черновик привязан к ревизии: если задачу успели изменить, старый рисунок не затирает новую версию.
      const draft = JSON.parse(raw) as { revision?: number; document?: BoardDocument };
      if (draft?.revision === item.revision && draft.document?.objects) {
        scene = draft.document;
        status("Восстановлен локальный черновик сцены");
      }
    }
  } catch { /* ignore */ }
  scene = withSolution(scene);
  return {
    item,
    scene,
    api,
    async save(document) {
      const result = await api.saveBankScene(itemId, document, item.revision);
      item.revision = result.item.revision;
      try { localStorage.removeItem(draftKey(itemId)); } catch { /* ignore */ }
      status("Сцена сохранена в банк");
      return result.item;
    },
    async reset() {
      await api.deleteBankScene(itemId);
      const next = withSolution(createTaskDocument(itemId, { preserveIds: true, statement: item.statement, title: item.title, sceneKind: item.sceneKind }));
      try { localStorage.removeItem(draftKey(itemId)); } catch { /* ignore */ }
      status("Вернули автогенерацию");
      return next;
    },
    prepare: withSolution,
    preview(mode) {
      return createTaskDocument(itemId, { mode, scene, statement: item.statement, title: item.title, sceneKind: item.sceneKind });
    },
  };
}

export function saveBankEditDraft(itemId: string, document: BoardDocument, revision: number) {
  try { localStorage.setItem(draftKey(itemId), JSON.stringify({ revision, document })); }
  catch { /* quota */ }
}
