import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, RecordFact, ScopedThreadRef } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT, useLocale, useMessages } from "gt-react";
import type { ReactNode } from "react";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { ArrowUpRightIcon, ClockIcon, PlusIcon, SignpostIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { buildThreadRouteParams } from "~/threadRoutes";

import { SourceTag } from "../chat/ToolSourceTags";
import { Button } from "../ui/button";
import {
  customerOf,
  customerOfThread,
  customerParamOf,
  whyNow,
  type WorkFacts,
  type WorkItem,
  type WorkThread,
} from "./accountsWorkspace.logic";
import { CustomerSnoozeMenu } from "./CustomerSnoozeMenu";
import { PLAYS } from "./plays";
import { usePlayRunner } from "./usePlayRunner";
import { useRecordPresentation } from "./useRecordPresentation";
import { useWorkList } from "./useWorkList";
import { ATTENTION_DOT, useWhyNowLabel } from "./workLabels";

/** The customer above one of their conversations; nothing for a conversation about no one. */
export function ThreadCustomerBar({ threadRef }: { threadRef: ScopedThreadRef }) {
  const { list, environmentId, now } = useWorkList();
  const item = customerOfThread(list, threadRef);
  if (item === null || environmentId === null) return null;
  return (
    <CustomerBar item={item} environmentId={environmentId} now={now} conversation={threadRef} />
  );
}

/** Who the customer is, why they matter now, and the plays that move them forward. */
export function CustomerBar({
  item,
  environmentId,
  now,
  conversation,
}: {
  item: WorkItem;
  environmentId: EnvironmentId;
  now: number;
  /** Plays go here; null starts a new conversation. */
  conversation: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const whyNowLabel = useWhyNowLabel();
  const { run, busy } = usePlayRunner(item, environmentId, conversation);
  const { url, problem, dealFacts } = useRecordPresentation(item.record, environmentId);
  const customer = customerOf(item);
  const nextStep = item.nextStep;
  // The next step has its own line, so the header says why else the customer matters now.
  const why = whyNowLabel(whyNow({ ...item, nextStep: null }, now)) ?? problem;
  const setAside =
    item.snooze?.kind === "snoozed"
      ? gt`Snoozed · back in ${{ wake: snoozeWakeLabel(item.snooze.until, { now: new Date(now).toISOString() }, m) }}`
      : item.snooze?.kind === "done"
        ? gt`Done for now`
        : null;
  const currentKey = conversation === null ? null : scopedThreadKey(conversation);

  return (
    <section
      aria-label={customer}
      className="flex shrink-0 flex-col gap-2 border-b border-border/60 px-4 py-2.5 sm:px-5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h2 className="truncate text-sm font-semibold text-foreground">{customer}</h2>
          {why !== null ? (
            <span className="truncate text-xs text-muted-foreground">{why}</span>
          ) : null}
        </div>
        {item.threads.length > 1 || (conversation === null && item.threads.length > 0) ? (
          <nav
            aria-label={gt`Conversations about ${{ customer }}`}
            className="hidden min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] md:flex"
          >
            {item.threads.map((thread) => (
              <ConversationTab
                key={threadKeyOf(thread)}
                thread={thread}
                selected={currentKey === threadKeyOf(thread)}
              />
            ))}
          </nav>
        ) : null}
        {conversation === null ? null : (
          <Button
            size="xs"
            variant="ghost"
            className="shrink-0"
            render={<Link to="/accounts" search={{ customer: customerParamOf(item) }} />}
          >
            <PlusIcon aria-hidden />
            <T context="button: start a new conversation about this customer">New</T>
          </Button>
        )}
        <CustomerSnoozeMenu
          item={item}
          environmentId={environmentId}
          trigger={
            <Button size="xs" variant="ghost" className="shrink-0">
              <ClockIcon aria-hidden />
              {setAside ?? (
                <T context="button: hide this customer until later or until something new happens">
                  Snooze
                </T>
              )}
            </Button>
          }
        />
        <Button
          size="icon-xs"
          variant="ghost"
          render={<a href={url} target="_blank" rel="noopener noreferrer" />}
          aria-label={gt`Open ${{ title: item.record.title }} in Dynamics 365`}
          title={gt`Open in Dynamics 365`}
        >
          <ArrowUpRightIcon aria-hidden />
        </Button>
      </div>
      <CustomerFacts dealFacts={dealFacts} facts={item.facts} />
      <div className="-mx-1 flex min-w-0 items-center gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
        {nextStep !== null ? (
          <Button
            size="xs"
            className="max-w-80 shrink-0"
            disabled={busy}
            title={nextStep.text}
            onClick={() => void run({ type: "nextStep", step: nextStep.text })}
          >
            <SignpostIcon aria-hidden />
            <span className="truncate">{nextStep.text}</span>
          </Button>
        ) : null}
        {PLAYS.map((play) => (
          <Button
            key={play.id}
            size="xs"
            variant="outline"
            className="shrink-0"
            disabled={busy}
            onClick={() => void run({ type: "play", play: play.id })}
          >
            <play.Icon aria-hidden />
            {m(play.label)}
          </Button>
        ))}
      </div>
    </section>
  );
}

/**
 * The customer at a glance, grouped by the system each fact comes from: the CRM's live deal state,
 * then what the agent last found elsewhere, dated because it is not live.
 */
function CustomerFacts({
  dealFacts,
  facts,
}: {
  dealFacts: ReadonlyArray<string>;
  facts: WorkFacts | null;
}) {
  const gt = useGT();
  const locale = useLocale();
  const bySource = new Map<string, Array<RecordFact>>();
  for (const fact of facts?.items ?? []) {
    bySource.set(fact.source, [...(bySource.get(fact.source) ?? []), fact]);
  }
  if (dealFacts.length === 0 && bySource.size === 0) return null;
  const asOf =
    facts === null
      ? null
      : new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(
          new Date(facts.at),
        );
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 text-xs">
      {dealFacts.length > 0 ? (
        <FactGroup source="Dynamics 365">
          {dealFacts.map((fact) => (
            <span key={fact} className="shrink-0 text-foreground/85">
              {fact}
            </span>
          ))}
        </FactGroup>
      ) : null}
      {[...bySource].map(([source, group]) => (
        <FactGroup key={source} source={source}>
          {group.map((fact) => (
            <span key={fact.label} className="shrink-0">
              <span className="text-muted-foreground">{fact.label} </span>
              <span className="text-foreground/85">{fact.value}</span>
            </span>
          ))}
        </FactGroup>
      ))}
      {asOf === null ? null : (
        <span className="shrink-0 text-muted-foreground/80">{gt`as of ${{ date: asOf }}`}</span>
      )}
    </div>
  );
}

function FactGroup({ source, children }: { source: string; children: ReactNode }) {
  return (
    <div className="flex max-w-full min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
      <SourceTag>{source}</SourceTag>
      {children}
    </div>
  );
}

const threadKeyOf = (thread: WorkThread) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.threadId));

function ConversationTab({ thread, selected }: { thread: WorkThread; selected: boolean }) {
  return (
    <Link
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.threadId))}
      aria-current={selected ? "page" : undefined}
      className={cn(
        "flex max-w-48 shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        selected && "bg-accent text-foreground",
      )}
    >
      {thread.attention !== null ? (
        <span
          aria-hidden
          className={cn("size-1.5 shrink-0 rounded-full", ATTENTION_DOT[thread.attention])}
        />
      ) : null}
      <span className="truncate">{thread.title}</span>
    </Link>
  );
}
