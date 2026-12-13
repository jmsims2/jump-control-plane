import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { RecordReadError } from "@t3tools/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { ArrowRightIcon, CornerDownLeftIcon, PlugIcon } from "lucide-react";
import { useState } from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { isElectron } from "~/env";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { buildThreadRouteParams } from "~/threadRoutes";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  customerOf,
  customerParamOf,
  mostUrgent,
  openingThread,
  whyNow,
  type RailEntry,
} from "./accountsWorkspace.logic";
import { PrepTomorrowCard } from "./PrepTomorrowCard";
import { useAcknowledgeCustomer } from "./useCustomerSnooze";
import { useWorkList } from "./useWorkList";
import { ATTENTION_DOT, useAttentionLabel, useWhyNowLabel } from "./workLabels";

/** How many pieces of work Today leads with; the rail holds the rest. */
const FOCUS_COUNT = 5;

/** Where the day starts: what needs the user first, and one box to ask for anything. */
export function TodayPage() {
  const gt = useGT();
  const navigate = useNavigate();
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const { rail, failure, now, environmentId } = useWorkList();
  const acknowledge = useAcknowledgeCustomer(environmentId);
  const whyNowLabel = useWhyNowLabel();
  const attentionLabel = useAttentionLabel();
  const [ask, setAsk] = useState("");

  const count = (group: "waiting" | "working") =>
    rail.groups.find((entry) => entry.group === group)?.entries.length ?? 0;
  const focus = rail.groups
    .filter(({ group }) => group !== "other" && group !== "snoozed" && group !== "done")
    .flatMap(({ entries }) => entries)
    .slice(0, FOCUS_COUNT);

  const open = (entry: RailEntry) => {
    if (entry.kind === "customer") acknowledge(entry.item);
    const thread = entry.kind === "thread" ? entry.thread : openingThread(entry.item);
    if (thread !== null) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.threadId)),
      });
    } else if (entry.kind === "customer") {
      void navigate({ to: "/accounts", search: { customer: customerParamOf(entry.item) } });
    }
  };
  const submit = () => {
    const prompt = ask.trim();
    if (prompt === "") return;
    if (defaultProjectRef === null) {
      openCommandPalette({ open: "new-thread-in" });
      return;
    }
    void handleNewThread(defaultProjectRef, { prompt });
  };

  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, gt({ context: "the home screen" })`Today`)}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {isElectron ? <WorkspacePageHeader electron /> : null}
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto scrollbar-gutter-both px-6 py-10 sm:py-16">
        <div className="flex w-full max-w-xl flex-col gap-8">
          <header className="flex flex-col gap-1">
            <h1 className="text-xl font-semibold text-foreground">
              <T context="heading of the user's home screen">Today</T>
            </h1>
            <p className="text-sm text-muted-foreground">
              <T context="summary of the user's day; each number counts pieces of work">
                <Var>{count("waiting")}</Var> waiting on you · <Var>{count("working")}</Var> in
                progress
              </T>
            </p>
          </header>

          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <Input
              value={ask}
              onValueChange={setAsk}
              placeholder={gt`What do you want to get done?`}
              aria-label={gt`What do you want to get done?`}
            />
            <Button
              type="submit"
              size="icon-sm"
              variant="outline"
              aria-label={gt`Start`}
              disabled={ask.trim() === ""}
            >
              <CornerDownLeftIcon aria-hidden />
            </Button>
          </form>

          {failure !== null ? <ConnectorNotice failure={failure} /> : null}

          {focus.length > 0 ? (
            <section className="flex flex-col gap-1">
              <h2 className="pb-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
                <T context="heading: the work to do first today">Start here</T>
              </h2>
              <ul className="flex flex-col gap-1.5">
                {focus.map((entry) => {
                  const attention =
                    entry.kind === "thread"
                      ? entry.thread.attention
                      : mostUrgent(entry.item.threads);
                  const title =
                    entry.kind === "thread" ? entry.thread.title : customerOf(entry.item);
                  const reason =
                    entry.kind === "thread"
                      ? attention !== null
                        ? attentionLabel(attention)
                        : null
                      : whyNowLabel(whyNow(entry.item, now));
                  return (
                    <li
                      key={
                        entry.kind === "thread"
                          ? `t:${entry.thread.environmentId}:${entry.thread.threadId}`
                          : `c:${entry.item.key}`
                      }
                    >
                      <button
                        type="button"
                        onClick={() => open(entry)}
                        className="flex w-full cursor-pointer items-center gap-3 rounded-lg border border-border/70 bg-card/40 px-3 py-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "size-2 shrink-0 rounded-full",
                            attention !== null
                              ? ATTENTION_DOT[attention]
                              : "bg-muted-foreground/30",
                          )}
                        />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-medium text-foreground">
                            {title}
                          </span>
                          {reason !== null ? (
                            <span className="truncate text-xs text-muted-foreground">{reason}</span>
                          ) : null}
                        </span>
                        <ArrowRightIcon
                          aria-hidden
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : (
            <p className="text-sm text-muted-foreground">
              <T context="Today with nothing to do">
                Nothing needs you right now. Ask for anything above.
              </T>
            </p>
          )}

          {environmentId !== null && failure === null ? (
            <PrepTomorrowCard environmentId={environmentId} now={now} />
          ) : null}
        </div>
      </div>
    </SidebarInset>
  );
}

function ConnectorNotice({ failure }: { failure: RecordReadError }) {
  const gt = useGT();
  const text =
    failure.reason === "signed-out"
      ? gt`Sign in to Dynamics 365 to see the renewals and customers you own.`
      : failure.reason === "no-connector"
        ? gt`Connect Dynamics 365 to see the renewals and customers you own, ranked by what needs you today.`
        : gt`Couldn't reach Dynamics 365. Your renewals and customers show here once it answers.`;
  return (
    <div className="flex items-center gap-3 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
      <PlugIcon aria-hidden className="size-4 shrink-0" />
      <span className="flex-1">{text}</span>
      <Button size="xs" variant="ghost" render={<Link to="/settings/tools" />}>
        <T>Open connectors</T>
      </Button>
    </div>
  );
}
