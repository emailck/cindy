import type { AccountIdentity, CachedInstance } from "./api";
import type { Key } from "./i18n";

/** Name and email on one line; API Key logins never show an identity. */
export function accountName(
  account: AccountIdentity | null | undefined,
): string | undefined {
  if (!account) return undefined;
  if (account.loginMethod === "api-key") return "API Key";
  const { displayName, email } = account;
  if (displayName && email && displayName.toLowerCase() !== email.toLowerCase())
    return `${displayName} (${email})`;
  return email ?? displayName;
}

export const signedIn = (item: CachedInstance, kind: "cindy" | "provider") =>
  kind === "cindy"
    ? item.authentication?.cindy === "stored"
    : item.authentication?.provider === "authenticated";

/** "Last account: ..." while the slot is not signed in; undefined otherwise. */
export function lastAccountText(
  item: CachedInstance,
  kind: "cindy" | "provider",
  t: (key: Key) => string,
): string | undefined {
  const name = signedIn(item, kind)
    ? undefined
    : accountName(item.lastAccounts?.[kind]);
  return name && t("lastAccount").replace("{account}", () => name);
}
