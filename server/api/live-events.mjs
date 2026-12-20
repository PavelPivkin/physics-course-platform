import { EventEmitter } from "node:events";

/**
 * Шина событий доступа. Сообщения WebSocket больше не проверяют права в базе:
 * комнаты держат права участников в памяти, а любая смена прав, группы, ссылки,
 * выход из аккаунта или удаление доски сообщает об этом здесь (после коммита).
 * Периодическая сверка раз в 30 с остаётся страховкой на случай пропущенного события.
 */
export const liveEvents = new EventEmitter();
liveEvents.setMaxListeners(100);

/** Права, ссылка, группа или удаление конкретной доски. */
export const emitBoardAccess = (boardId) => { liveEvents.emit("board", String(boardId)); };
/** Выход из аккаунта, смена роли, удаление пользователя. */
export const emitUserAccess = (userId) => { liveEvents.emit("user", String(userId)); };
/** Состав группы изменился: затронуты все доски группы, где участвует пользователь. */
export const emitGroupAccess = (groupId, userId = null) => { liveEvents.emit("group", { groupId: String(groupId), userId: userId ? String(userId) : null }); };
