import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  RecordReadError,
  type EnvironmentId,
  type OwnedRecord,
  type ScopedProjectRef,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowLeftIcon,
  ArrowUpRightIcon,
  BuildingIcon,
  CornerDownLeftIcon,
  MessageSquareIcon,
  PlugIcon,
  PlusIcon,
  SignpostIcon,
} from "lucide-react";
import { useState } from "react";

import { isElectron } from "~/env";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn, newMessageId, newThreadId } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { readThreadShell, readThreadShells, useVisibleThreadShells } from "~/state/entities";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { recordEnvironment, setPendingRecordLinks } from "~/state/records";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { DEFAULT_INTERACTION_MODE } from "~/types";
import { useUiStateStore } from "~/uiStateStore";

import { RelativeTime } from "../RelativeTime";
import { PageEmptyState, PageEmptyTile, PageEmptyTiles } from "../PageEmptyState";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { EmbeddedThreadPane } from "../workflows/WorkflowThreadPane";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  buildWorkList,
  customerOf,
  mostUrgent,
  openingThread,
  whyNow,
  type ThreadAttention,
  type WhyNow,
  type WorkItem,
  type WorkList,
  type WorkSection,
  type WorkThread,
} from "./accountsWorkspace.logic";
import { askPrompt, nextStepPrompt, PLAYS, playPrompt } from "./plays";
import { useRecordPresentation } from "./useRecordPresentation";

const isRecordReadError = Schema.is(RecordReadError);
const NO_OWNED: ReadonlyArray<OwnedRecord> = [];

const ATTENTION_DOT: Record<ThreadAttention, string> = {
  approval: "bg-amber-500 dark:bg-amber-300/90",
  input: "bg-indigo-500 dark:bg-indigo-300/90",
  failed: "bg-red-500 dark:bg-red-300/90",
  result: "bg-emerald-500 dark:bg-emerald-300/90",
};

function useAttentionLabel() {
  const gt = useGT();
  return (attention: ThreadAttention) =>
    attention === "approval"
      ? gt`Needs your approval`
      : attention === "input"
        ? gt`Needs your answer`
        : attention === "failed"
          ? gt`Stopped with an error`
          : gt`New result`;
}

function useWorkList(environmentId: EnvironmentId | null) {
  const shells = useVisibleThreadShells();
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);
  const now = useNowMinute();
  const owned = useEnvironmentQuery(
    environmentId === null ? null : recordEnvironment.owned({ environmentId, input: {} }),
  );
  const list = buildWorkList({
    owned: owned.data?.records ?? NO_OWNED,
    shells,
    lastVisitedAt: (shell) =>
      resolveThreadLastVisitedAt(
        shell.lastVisitedAt,
        localVisits[scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id))],
      ),
    now: Date.parse(`${now}Z`),
  });
  const failure = isRecordReadError(owned.failure) ? owned.failure : null;
  return {
    list,
    failure,
    loading: owned.data === null && owned.failure === null,
    // The tick is a UTC minute, "2026-12-12T13:48".
    now: Date.parse(`${now}Z`),
  };
}

function SectionTitle({ section, count }: { section: WorkSection; count: number }) {
  const title = {
    waiting: <T context="worklist section: conversations that need the user">Waiting on you</T>,
    due: <T context="worklist section: renewals closing soon">Renewals due</T>,
    quiet: <T context="worklist section: customers with no recent contact">Going quiet</T>,
    book: <T context="worklist section: the rest of the user's customers">Your book</T>,
  } satisfies Record<WorkSection, unknown>;
  return (
    <h2 className="flex items-center gap-2 px-2 pt-3 pb-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
      {title[section]}
      <span className="tabular-nums text-muted-foreground/70">{count}</span>
    </h2>
  );
}

function WorkRow({
  item,
  now,
  selected,
  onSelect,
}: {
  item: WorkItem;
  now: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const whyNowLabel = useWhyNowLabel();
  const urgent = mostUrgent(item.threads);
  const subtitle = whyNowLabel(whyNow(item, now)) ?? item.detail?.amount;
  return (
    <li>
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className={cn(
          "flex w-full min-w-0 cursor-pointer items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          selected && "bg-accent",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "mt-1.5 size-2 shrink-0 rounded-full",
            urgent !== null ? ATTENTION_DOT[urgent] : "bg-muted-foreground/30",
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium text-foreground">{customerOf(item)}</span>
          {subtitle ? (
            <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

function useWhyNowLabel() {
  const gt = useGT();
  const attentionLabel = useAttentionLabel();
  return (why: WhyNow | null) =>
    why === null
      ? null
      : why.kind === "attention"
        ? attentionLabel(why.attention)
        : why.kind === "step"
          ? why.text
          : why.kind === "closes"
            ? why.days < 0
              ? gt`Renewal was due ${{ days: -why.days }} days ago`
              : why.days === 0
                ? gt`Renewal closes today`
                : why.days === 1
                  ? gt`Renewal closes tomorrow`
                  : gt`Renewal closes in ${{ days: why.days }} days`
            : gt`No contact in ${{ days: why.days }} days`;
}

const threadKeyOf = (thread: WorkThread) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.threadId));

/** The rep's latest own conversation, whose model and access a new play conversation reuses. */
function latestShellIn(projectRef: ScopedProjectRef) {
  return (
    readThreadShells()
      .filter(
        (shell) =>
          shell.environmentId === projectRef.environmentId &&
          shell.projectId === projectRef.projectId &&
          shell.archivedAt === null &&
          shell.forkedFrom === null &&
          shell.workflowRun === undefined &&
          shell.linkOrigin === undefined,
      )
      .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null
  );
}

function ConversationTab({
  thread,
  selected,
  onSelect,
}: {
  thread: WorkThread;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={cn(
        "flex max-w-56 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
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
    </button>
  );
}

function AccountWorkspace({
  item,
  environmentId,
  now,
  onBack,
}: {
  item: WorkItem;
  environmentId: EnvironmentId;
  now: number;
  onBack: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const whyNowLabel = useWhyNowLabel();
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const linkRecord = useAtomCommand(threadEnvironment.linkRecord, { reportFailure: true });
  const [question, setQuestion] = useState("");
  // Pinned on open so a ranking change never swaps the conversation under the rep. undefined
  // follows the opening conversation until there is one; null is a new conversation.
  const [chosenRef, setChosenRef] = useState<ScopedThreadRef | null | undefined>(() => {
    const first = openingThread(item);
    return first === null ? undefined : scopeThreadRef(first.environmentId, first.threadId);
  });
  const [sending, setSending] = useState(false);
  const { url, problem } = useRecordPresentation(item.record, environmentId);
  const customer = customerOf(item);
  // The next step has its own card, so the header says why else the customer matters now.
  const why = whyNowLabel(whyNow({ ...item, nextStep: null }, now));
  const target = { record: item.record, detail: item.detail };

  const opening = openingThread(item);
  const conversationRef =
    chosenRef !== undefined
      ? chosenRef
      : opening === null
        ? null
        : scopeThreadRef(opening.environmentId, opening.threadId);
  const conversationKey = conversationRef === null ? null : scopedThreadKey(conversationRef);

  const failed = () =>
    toastManager.add({ type: "error", title: gt`Couldn't send that. Try again.` });

  const sendInto = async (ref: ScopedThreadRef, text: string) => {
    const shell = readThreadShell(ref);
    if (shell === null) return false;
    const result = await startTurn({
      environmentId: ref.environmentId,
      input: {
        threadId: ref.threadId,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: shell.runtimeMode,
        interactionMode: shell.interactionMode,
        createdAt: new Date().toISOString(),
      },
    });
    if (result._tag === "Failure") failed();
    return result._tag === "Success";
  };

  const startConversation = async (text: string, title: string) => {
    if (defaultProjectRef === null) {
      toastManager.add({
        type: "error",
        title: gt`Add a workspace first`,
        description: gt`Conversations need a workspace to start in.`,
      });
      return false;
    }
    const like = latestShellIn(defaultProjectRef);
    if (like === null) {
      // No conversation to copy a model from yet: open a draft, linked when the rep sends it.
      const opened = await handleNewThread(defaultProjectRef, { prompt: text });
      if (opened === null) return false;
      setPendingRecordLinks(scopeThreadRef(defaultProjectRef.environmentId, opened.threadId), [
        item.record,
      ]);
      return true;
    }
    const threadId = newThreadId();
    const createdAt = new Date().toISOString();
    const result = await startTurn({
      environmentId: defaultProjectRef.environmentId,
      input: {
        threadId,
        message: { messageId: newMessageId(), role: "user", text, attachments: [] },
        runtimeMode: like.runtimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
        createdAt,
        bootstrap: {
          createThread: {
            projectId: defaultProjectRef.projectId,
            title,
            modelSelection: like.modelSelection,
            runtimeMode: like.runtimeMode,
            interactionMode: DEFAULT_INTERACTION_MODE,
            branch: null,
            worktreePath: null,
            createdAt,
          },
        },
      },
    });
    if (result._tag === "Failure") {
      failed();
      return false;
    }
    void linkRecord({
      environmentId: defaultProjectRef.environmentId,
      input: {
        threadId,
        source: item.record.source,
        host: item.record.host,
        entity: item.record.entity,
        id: item.record.id,
        title: item.record.title,
        linkedBy: "manual",
      },
    });
    setChosenRef(scopeThreadRef(defaultProjectRef.environmentId, threadId));
    return true;
  };

  const run = async (text: string, title: string) => {
    if (sending) return false;
    setSending(true);
    try {
      return await (conversationRef === null
        ? startConversation(text, title)
        : sendInto(conversationRef, text));
    } finally {
      setSending(false);
    }
  };
  const ask = async () => {
    if (question.trim() === "") return;
    if (await run(askPrompt(question, target), customer)) setQuestion("");
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-col gap-3 border-b border-border/60 px-4 pt-3 pb-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            size="icon-sm"
            variant="ghost"
            className="lg:hidden"
            onClick={onBack}
            aria-label={gt`All accounts`}
          >
            <ArrowLeftIcon aria-hidden />
          </Button>
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 className="truncate text-base leading-6 font-semibold text-foreground">
              {customer}
            </h2>
            {why !== null || problem !== null ? (
              <p className="truncate text-xs text-muted-foreground">{why ?? problem}</p>
            ) : null}
          </div>
          <Button
            size="icon-sm"
            variant="ghost"
            render={<a href={url} target="_blank" rel="noopener noreferrer" />}
            aria-label={gt`Open ${{ title: item.record.title }} in Dynamics 365`}
            title={gt`Open in Dynamics 365`}
          >
            <ArrowUpRightIcon aria-hidden />
          </Button>
        </div>

        {item.nextStep !== null ? (
          <section className="flex items-center gap-3 rounded-lg border border-border/70 bg-card/40 px-3 py-2">
            <SignpostIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm text-foreground">{item.nextStep.text}</span>
              <span className="truncate text-xs text-muted-foreground">
                <T context="where a next step came from: a conversation title and when">
                  Next step from <Var>{item.nextStep.threadTitle}</Var> ·{" "}
                  <RelativeTime timestamp={item.nextStep.at} />
                </T>
              </span>
            </div>
            <Button
              size="sm"
              disabled={sending}
              onClick={() => void run(nextStepPrompt(item.nextStep?.text ?? "", target), customer)}
            >
              <T context="button: have the agent carry out the suggested next step">Do it</T>
            </Button>
          </section>
        ) : null}

        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none] lg:flex-wrap">
          {PLAYS.map((play) => (
            <Button
              key={play.id}
              size="xs"
              variant="outline"
              className="shrink-0"
              disabled={sending}
              onClick={() =>
                void run(playPrompt(play.id, target), `${m(play.label)} · ${customer}`)
              }
            >
              <play.Icon aria-hidden />
              {m(play.label)}
            </Button>
          ))}
        </div>

        {item.threads.length > 0 ? (
          <nav
            aria-label={gt`Conversations about ${{ customer }}`}
            className="-mx-1 flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]"
          >
            {item.threads.map((thread) => (
              <ConversationTab
                key={threadKeyOf(thread)}
                thread={thread}
                selected={conversationKey === threadKeyOf(thread)}
                onSelect={() => setChosenRef(scopeThreadRef(thread.environmentId, thread.threadId))}
              />
            ))}
            <Button
              size="xs"
              variant="ghost"
              className="shrink-0"
              aria-pressed={conversationRef === null}
              onClick={() => setChosenRef(null)}
            >
              <PlusIcon aria-hidden />
              <T context="button: start a new conversation about this customer">New</T>
            </Button>
          </nav>
        ) : null}
      </header>

      {conversationRef !== null ? (
        <EmbeddedThreadPane key={scopedThreadKey(conversationRef)} threadRef={conversationRef} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="max-w-sm text-sm text-muted-foreground">
            <T context="empty conversation about a customer: how to begin">
              Pick a play above, or ask anything about <Var>{customer}</Var>.
            </T>
          </p>
          <form
            className="flex w-full max-w-xl items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void ask();
            }}
          >
            <Input
              value={question}
              onValueChange={setQuestion}
              placeholder={gt`Ask about ${{ customer }}…`}
              aria-label={gt`Ask about ${{ customer }}`}
            />
            <Button
              type="submit"
              size="icon-sm"
              variant="outline"
              aria-label={gt`Ask`}
              disabled={sending || question.trim() === ""}
            >
              <CornerDownLeftIcon aria-hidden />
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}

function AccountsEmpty({ failure }: { failure: RecordReadError | null }) {
  const gt = useGT();
  const description =
    failure?.reason === "signed-out"
      ? gt`Sign in to Dynamics 365 to see the renewals and accounts you own.`
      : failure?.reason === "unreachable"
        ? gt`Couldn't reach Dynamics 365. Your renewals and accounts show here once it answers.`
        : failure?.reason === "no-connector"
          ? gt`Connect Dynamics 365 to see the renewals and accounts you own, ranked by what needs you today.`
          : gt`You don't own any open renewals or accounts in Dynamics 365 yet.`;
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6">
      <PageEmptyState
        icon={<BuildingIcon />}
        title={gt`Your book of business`}
        description={description}
      >
        <PageEmptyTiles wide>
          <PageEmptyTile
            icon={<PlugIcon />}
            title={gt`Connect your CRM`}
            description={gt`Add the Dynamics 365 connector and sign in once.`}
          >
            <Button size="sm" variant="ghost" render={<Link to="/settings/tools" />}>
              <T>Open connectors</T>
            </Button>
          </PageEmptyTile>
          <PageEmptyTile
            icon={<MessageSquareIcon />}
            title={gt`Ask about an account`}
            description={gt`Try “Which of my season ticket holders are at risk of not renewing?”`}
          >
            <Button size="sm" variant="ghost" render={<Link to="/new" />}>
              <T>Start a conversation</T>
            </Button>
          </PageEmptyTile>
        </PageEmptyTiles>
      </PageEmptyState>
    </div>
  );
}

export function AccountsPage() {
  const environmentId = usePrimaryEnvironmentId();
  const { list, failure, loading, now } = useWorkList(environmentId);
  // Nothing opens until the rep picks a customer: an open conversation counts as read.
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const items = list.sections.flatMap((section) => section.items);
  const selected = items.find((item) => item.key === selectedKey) ?? null;

  return (
    <SidebarInset
      {...workspaceAreaProps("accounts", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <h1 className="flex-1 truncate text-sm font-medium">
            <T context="page title: the sales rep's customers and renewals">Accounts</T>
          </h1>
        </WorkspacePageHeader>
        {items.length === 0 || environmentId === null ? (
          loading ? null : (
            <AccountsEmpty failure={failure} />
          )
        ) : (
          <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(240px,300px)_1fr]">
            <nav
              className={cn(
                "min-h-0 overflow-y-auto border-border/60 p-2 lg:border-r",
                selected !== null && "hidden lg:block",
              )}
            >
              {failure !== null ? <AccountsProblem failure={failure} /> : null}
              {list.sections.map(({ section, items: sectionItems }) => (
                <div key={section}>
                  <SectionTitle section={section} count={sectionItems.length} />
                  <ul className="flex flex-col">
                    {sectionItems.map((item) => (
                      <WorkRow
                        key={item.key}
                        item={item}
                        now={now}
                        selected={item.key === selected?.key}
                        onSelect={() => setSelectedKey(item.key)}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
            {selected !== null ? (
              <div className="min-h-0 min-w-0">
                <AccountWorkspace
                  key={selected.key}
                  item={selected}
                  environmentId={environmentId}
                  now={now}
                  onBack={() => setSelectedKey(null)}
                />
              </div>
            ) : (
              <TodaySummary list={list} />
            )}
          </div>
        )}
      </div>
    </SidebarInset>
  );
}

function TodaySummary({ list }: { list: WorkList }) {
  const count = (section: WorkSection) =>
    list.sections.find((entry) => entry.section === section)?.items.length ?? 0;
  const waiting = count("waiting");
  const due = count("due");
  const quiet = count("quiet");
  return (
    <div className="hidden min-h-0 flex-col items-center justify-center gap-2 px-6 text-center lg:flex">
      <h2 className="text-base font-semibold text-foreground">
        <T context="greeting above the rep's summary of the day">Your day</T>
      </h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        <T context="summary of the rep's day; each number counts customers">
          <Var>{waiting}</Var> waiting on you · <Var>{due}</Var> renewals due · <Var>{quiet}</Var>{" "}
          going quiet
        </T>
      </p>
      <p className="max-w-sm text-xs text-muted-foreground/80">
        <T context="hint: how to start working on a customer">
          Pick a customer to pick up where you left off.
        </T>
      </p>
    </div>
  );
}

function AccountsProblem({ failure }: { failure: RecordReadError }) {
  const gt = useGT();
  return (
    <p className="mx-2 mt-2 rounded-md bg-muted px-2 py-1.5 text-xs text-muted-foreground">
      {failure.reason === "signed-out"
        ? gt`Sign in to Dynamics 365 in Settings to see your whole book.`
        : gt`Showing accounts from your conversations. Dynamics 365 didn't answer.`}
    </p>
  );
}
