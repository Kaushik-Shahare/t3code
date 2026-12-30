import { useAtomValue } from "@effect/atom-react";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { LimitPoolWindow } from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react";

import type { ThreadDetailsUsageInput } from "../components/chat/ThreadDetailsUsage";
import {
  nextPoolReset,
  resolveThreadDetailsLimits,
} from "../components/chat/ThreadDetailsUsage.logic";
import { useClientSettings } from "../hooks/useSettings";
import { useNowMinute } from "../hooks/useNowMinute";
import { cn } from "../lib/utils";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../state/server";
import { formatShortTimestamp } from "../timestampFormat";
import { runAppCommand } from "./forcedCommand";

type UsageWindow = ServerProviderUsageWindow | LimitPoolWindow;

function readWindow(window: UsageWindow, now: number) {
  const pooled = "members" in window;
  const resetsAt = pooled
    ? nextPoolReset(window, now)?.at
    : window.resetsAt === undefined
      ? undefined
      : Date.parse(window.resetsAt);
  return {
    used: Math.round(pooled ? 100 - window.remainingPercent : window.usedPercent),
    resetsAt: resetsAt !== undefined && resetsAt > now ? new Date(resetsAt) : null,
  };
}

function toneOf(used: number) {
  return used >= 90 ? "text-(--tf-red)" : used >= 75 ? "text-(--tf-yellow)" : "text-(--tf-strong)";
}

/** Context and plan limits of the Claude in window 1, as its own status line shows them. */
export function ClaudeUsage({
  environmentId,
  cwd,
  usage,
}: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string | null;
  readonly usage: ThreadDetailsUsageInput;
}) {
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const providers = resolveProvidersForCwd(
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS,
    cwd,
  );
  const limits = resolveThreadDetailsLimits(
    usage.providerInstanceId,
    usage.model,
    providers,
    usage.sources,
    now,
  );
  const windows: readonly UsageWindow[] =
    limits?.kind === "pool" ? limits.windows : (limits?.limits.windows ?? []);
  const session = windows.find(({ kind }) => kind === "session");
  const weekly =
    windows.find(({ id }) => id === "seven_day") ?? windows.find(({ kind }) => kind === "weekly");
  const context = usage.contextWindow?.usedPercentage ?? null;
  const resetLabel = (at: Date) => {
    const time = formatShortTimestamp(at.toISOString(), timestampFormat);
    return at.toDateString() === new Date(now).toDateString()
      ? time
      : `${new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(at)} ${time}`;
  };
  return (
    <button
      type="button"
      data-tf-usage
      aria-label={gt`Context and plan limits used. Open usage`}
      onClick={() => runAppCommand("usage.open")}
    >
      <span>
        ctx{" "}
        <b className={context === null ? undefined : toneOf(context)}>
          {context === null ? "–" : `${Math.round(context)}%`}
        </b>
      </span>
      {(
        [
          ["5h", session],
          ["7d", weekly],
        ] as const
      ).map(([name, window]) => {
        // T3 reads limits only once usage access is allowed; the click opens the page that asks.
        if (!window)
          return windows.length === 0 ? (
            <span key={name}>
              {name} <b>–</b>
            </span>
          ) : null;
        const { used, resetsAt } = readWindow(window, now);
        return (
          <span key={name}>
            {name} <b className={cn(toneOf(used))}>{used}%</b>
            {resetsAt ? ` ↻ ${resetLabel(resetsAt)}` : null}
          </span>
        );
      })}
    </button>
  );
}
