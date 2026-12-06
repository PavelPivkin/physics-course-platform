import { useEffect, useSyncExternalStore } from "react";
import { readPreviewRole } from "../../lib/dev/previewRole.ts";
import { getAccount, type Account, type AccountState } from "../../lib/gamification/account.ts";
import { getStore } from "../../lib/gamification/client.ts";
import { applyProfileAudience, resolveProfileAudience } from "../../lib/gamification/profileNav.ts";

const SERVER_ACCOUNT_STATE: AccountState = { status: "disabled", me: null, login: null, link: null, dev: false, error: "" };

/** Состояние аккаунта (вход через бота, соединение с сервером). Подключение восстанавливается при первом использовании. */
export function useAccount(): { account: Account; state: AccountState } {
  const account = getAccount();
  const state = useSyncExternalStore(account.subscribe, account.getState, () => SERVER_ACCOUNT_STATE);
  useEffect(() => {
    void account.init();
  }, [account]);
  useEffect(() => {
    const preview = typeof window === "undefined" ? null : readPreviewRole(window.localStorage);
    applyProfileAudience(resolveProfileAudience({
      preview,
      meRole: state.me?.role,
      playerRole: getStore().getState().profile.role,
    }));
  }, [state.me?.role]);
  return { account, state };
}
