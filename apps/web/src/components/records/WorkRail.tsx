import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useLocation, useNavigate, useParams } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { SearchIcon, SquarePenIcon, SunIcon } from "lucide-react";
import type { ReactNode } from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { cn } from "~/lib/utils";
import { buildThreadRouteParams } from "~/threadRoutes";

import { RelativeTime } from "../RelativeTime";
import { SidebarChromeFooter, SidebarChromeHeader } from "../sidebar/SidebarChrome";
import { SidebarContent, useSidebarMobile } from "../ui/sidebar";
import {
  customerOf,
  customerParamOf,
  mostUrgent,
  openingThread,
  whyNow,
  type RailEntry,
  type RailGroup,
  type WorkThread,
} from "./accountsWorkspace.logic";
import { useWorkList } from "./useWorkList";
import { ATTENTION_DOT, useAttentionLabel, useWhyNowLabel } from "./workLabels";

const ROW_CLASS =
  "flex w-full min-w-0 cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** The app's navigation: the user's work, by what it needs from them. */
export function WorkRail({ isElectron }: { isElectron: boolean }) {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const { rail, now } = useWorkList();
  const params = useParams({ strict: false });
  const location = useLocation({
    select: (current) => ({
      pathname: current.pathname,
      customer: (current.search as { customer?: unknown }).customer,
    }),
  });
  const done = () => {
    if (isMobile) setOpenMobile(false);
  };
  const isThreadOpen = (thread: WorkThread) =>
    params.environmentId === thread.environmentId && params.threadId === thread.threadId;
  const openThread = (thread: WorkThread) => {
    done();
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.threadId)),
    });
  };
  const startConversation = () => {
    done();
    if (defaultProjectRef === null) openCommandPalette({ open: "new-thread-in" });
    else void handleNewThread(defaultProjectRef);
  };

  return (
    <>
      <SidebarChromeHeader isElectron={isElectron} />
      <SidebarContent className="min-h-full">
        <div className="mx-2 mb-2">
          <div className="flex items-center gap-1 pt-1">
            <button
              type="button"
              onClick={() => openCommandPalette()}
              className="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-border/70 px-2 text-sm text-muted-foreground transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <SearchIcon aria-hidden className="size-4 shrink-0" />
              <span className="truncate">
                <T context="rail button: search customers and conversations">Find anything</T>
              </span>
            </button>
            <button
              type="button"
              onClick={startConversation}
              aria-label={gt`New conversation`}
              className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <SquarePenIcon aria-hidden className="size-4" />
            </button>
          </div>

          <button
            type="button"
            aria-current={location.pathname === "/" ? "page" : undefined}
            onClick={() => {
              done();
              void navigate({ to: "/" });
            }}
            className={cn(
              ROW_CLASS,
              "mt-2 items-center text-sm",
              location.pathname === "/" && "bg-accent",
            )}
          >
            <SunIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <T context="rail link: the user's summary of the day">Today</T>
          </button>

          {rail.groups.map(({ group, entries }) => (
            <section key={group} className="mt-3">
              <GroupTitle group={group} count={entries.length} />
              <ul className="flex flex-col">
                {entries.map((entry) => (
                  <li key={entryKey(entry)}>
                    {entry.kind === "customer" ? (
                      <CustomerRow
                        entry={entry}
                        now={now}
                        selected={
                          entry.item.threads.some(isThreadOpen) ||
                          (location.pathname === "/accounts" &&
                            location.customer === customerParamOf(entry.item))
                        }
                        onOpen={() => {
                          const thread = openingThread(entry.item);
                          if (thread !== null) {
                            openThread(thread);
                            return;
                          }
                          done();
                          void navigate({
                            to: "/accounts",
                            search: { customer: customerParamOf(entry.item) },
                          });
                        }}
                      />
                    ) : (
                      <ThreadRow
                        thread={entry.thread}
                        selected={isThreadOpen(entry.thread)}
                        onOpen={() => openThread(entry.thread)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </SidebarContent>
      <SidebarChromeFooter />
    </>
  );
}

const entryKey = (entry: RailEntry) =>
  entry.kind === "customer"
    ? `customer:${entry.item.key}`
    : `thread:${entry.thread.environmentId}:${entry.thread.threadId}`;

function GroupTitle({ group, count }: { group: RailGroup; count: number }) {
  const title = {
    waiting: <T context="rail section: work that needs the user">Waiting on you</T>,
    working: <T context="rail section: work the agent is doing now">Working on it</T>,
    next: <T context="rail section: customers to work on next">Up next</T>,
    other: <T context="rail section: conversations about no particular customer">Other work</T>,
  } satisfies Record<RailGroup, ReactNode>;
  return (
    <h2 className="flex items-center justify-between px-2 pb-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
      {title[group]}
      <span className="tabular-nums text-muted-foreground/70">{count}</span>
    </h2>
  );
}

function RowShell({
  dot,
  title,
  subtitle,
  selected,
  onOpen,
}: {
  dot: string;
  title: string;
  subtitle: ReactNode;
  selected: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={selected ? "page" : undefined}
      onClick={onOpen}
      className={cn(ROW_CLASS, selected && "bg-accent")}
    >
      <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", dot)} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-foreground">{title}</span>
        {subtitle !== null ? (
          <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
        ) : null}
      </span>
    </button>
  );
}

const IDLE_DOT = "bg-muted-foreground/30";
const WORKING_DOT = "bg-sky-500 dark:bg-sky-300/90";

function CustomerRow({
  entry,
  now,
  selected,
  onOpen,
}: {
  entry: Extract<RailEntry, { kind: "customer" }>;
  now: number;
  selected: boolean;
  onOpen: () => void;
}) {
  const whyNowLabel = useWhyNowLabel();
  const { item } = entry;
  const urgent = mostUrgent(item.threads);
  const working = item.threads.some((thread) => thread.working);
  return (
    <RowShell
      dot={urgent !== null ? ATTENTION_DOT[urgent] : working ? WORKING_DOT : IDLE_DOT}
      title={customerOf(item)}
      subtitle={whyNowLabel(whyNow(item, now)) ?? item.detail?.amount ?? null}
      selected={selected}
      onOpen={onOpen}
    />
  );
}

function ThreadRow({
  thread,
  selected,
  onOpen,
}: {
  thread: WorkThread;
  selected: boolean;
  onOpen: () => void;
}) {
  const attentionLabel = useAttentionLabel();
  return (
    <RowShell
      dot={
        thread.attention !== null
          ? ATTENTION_DOT[thread.attention]
          : thread.working
            ? WORKING_DOT
            : IDLE_DOT
      }
      title={thread.title}
      subtitle={
        thread.attention !== null ? (
          attentionLabel(thread.attention)
        ) : thread.working ? (
          <T context="rail: the agent is working on this conversation">Working…</T>
        ) : (
          <RelativeTime timestamp={thread.updatedAt} />
        )
      }
      selected={selected}
      onOpen={onOpen}
    />
  );
}
