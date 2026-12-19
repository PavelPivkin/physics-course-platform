import "./tz.mjs";
import { buildApp } from "./app.mjs";
import { loadConfig } from "./config.mjs";
import { befriendAllRealUsers, ensureDevBots } from "./devbots.mjs";
import { createPool, migrate } from "./db.mjs";
import { promoteCreators } from "./service.mjs";
import { refreshBankCache } from "./bank-cache.mjs";
import { ensureAiCreatorUser } from "./ai-token.mjs";
import { refreshTestsCache } from "./tests-cache.mjs";
import { startBotPolling } from "./polling.mjs";
import { startScheduler } from "./scheduler.mjs";

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const app = buildApp({ pool, config });

await migrate(pool, app.log);
await ensureAiCreatorUser(pool);
await refreshBankCache(pool);
await refreshTestsCache(pool);
const promotedCreators = await promoteCreators(pool, config);
if (promotedCreators) app.log.info(`Роль creator выдана ${promotedCreators} аккаунт(ам)`);
if (config.devBots) {
  await ensureDevBots(pool);
  const linked = await befriendAllRealUsers(pool);
  app.log.info(`DEV_BOTS: тестовые друзья готовы${linked ? `, новых дружб: ${linked}` : ""}`);
}
const stopScheduler = startScheduler(pool, config, app.log);
const stopPolling = startBotPolling(config, app.handleBotStart, app.log);

const shutdown = async (signal) => {
  app.log.info(`Получен ${signal}, останавливаемся`);
  stopScheduler();
  stopPolling();
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

await app.listen({ port: config.port, host: config.host });
app.log.info(`API готов: http://localhost:${config.port}/api/health · боты: ${config.botMode}${config.devBots ? " · DEV_BOTS" : ""}`);
