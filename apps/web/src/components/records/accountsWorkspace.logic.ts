import {
  hasUnseenCompletion,
  type ThreadUnseenCompletionInput,
} from "@t3tools/client-runtime/state/thread-status";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import {
  threadRecordKeyOf,
  type CustomerSnooze,
  type EnvironmentId,
  type OwnedRecord,
  type RecordDetail,
  type RecordFact,
  type ThreadId,
  type ThreadRecordKey,
  type ThreadRecordLink,
} from "@t3tools/contracts";

import type { SidebarThreadSummary } from "~/types";

/** Why a thread needs the rep, most urgent first. */
export type ThreadAttention = "approval" | "input" | "failed" | "result";

export interface WorkThread {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
  readonly updatedAt: string;
  readonly attention: ThreadAttention | null;
  /** The agent is on it right now. */
  readonly working: boolean;
  /** When the latest request was made in it, the last time anyone started work there. */
  readonly lastRunAt: string | null;
}

/**
 * A customer the rep set aside. "back" woke, from its time or from something new, and leads the
 * list until the rep opens it.
 */
export type WorkSnooze =
  | { readonly kind: "snoozed"; readonly until: string }
  | { readonly kind: "done"; readonly at: string }
  | { readonly kind: "back" };

export interface WorkNextStep {
  readonly text: string;
  readonly at: string;
  readonly threadTitle: string;
}

/** What the agent last reported about the customer from other systems, as of `at`. */
export interface WorkFacts {
  readonly items: ReadonlyArray<RecordFact>;
  readonly at: string;
}

export interface WorkItem {
  readonly key: string;
  readonly record: ThreadRecordKey & { readonly title: string };
  /** The CRM's state when the rep owns the record; linked-only records read it on demand. */
  readonly detail: RecordDetail | null;
  /** Threads on this record, or on its customer and the customer's other opportunities. */
  readonly threads: ReadonlyArray<WorkThread>;
  readonly nextStep: WorkNextStep | null;
  readonly facts: WorkFacts | null;
  readonly lastActivityAt: string | null;
  readonly snooze: WorkSnooze | null;
}

export type WorkShell = Pick<
  SidebarThreadSummary,
  | "environmentId"
  | "id"
  | "title"
  | "updatedAt"
  | "archivedAt"
  | "records"
  | "lastVisitedAt"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingSubagentRequest"
  | "latestRun"
  | "hasActionableProposedPlan"
  | "interactionMode"
  | "runtime"
  | "remoteWorking"
  | "linkOrigin"
  | "workflowRun"
>;

export type WorkSection = "waiting" | "due" | "quiet" | "book";

export interface WorkList {
  readonly sections: ReadonlyArray<{
    readonly section: WorkSection;
    readonly items: ReadonlyArray<WorkItem>;
  }>;
  readonly count: number;
  /** Set aside until a time, soonest first; they show anyway while they need the rep. */
  readonly snoozed: ReadonlyArray<WorkItem>;
  /** Done for now, most recent first, until something new happens. */
  readonly done: ReadonlyArray<WorkItem>;
}

const DAY_MS = 86_400_000;
/** Renewals closing within this window are due. */
const DUE_WINDOW_DAYS = 45;
/** Records untouched for this long are going quiet. */
const QUIET_AFTER_DAYS = 14;

const ATTENTION_ORDER: ReadonlyArray<ThreadAttention> = ["approval", "input", "failed", "result"];

function threadAttention(
  thread: Pick<
    SidebarThreadSummary,
    "hasPendingApprovals" | "hasPendingUserInput" | "pendingSubagentRequest"
  > &
    ThreadUnseenCompletionInput &
    Parameters<typeof hasUnseenRunFailure>[0],
): ThreadAttention | null {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") return "approval";
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") return "input";
  if (hasUnseenRunFailure(thread)) return "failed";
  if (hasUnseenCompletion(thread)) return "result";
  return null;
}

export function mostUrgent(threads: ReadonlyArray<WorkThread>): ThreadAttention | null {
  for (const attention of ATTENTION_ORDER) {
    if (threads.some((thread) => thread.attention === attention)) return attention;
  }
  return null;
}

function workThreadOf(
  shell: WorkShell,
  lastVisitedAt: (thread: WorkShell) => string | undefined,
): WorkThread {
  return {
    environmentId: shell.environmentId,
    threadId: shell.id,
    title: shell.title,
    updatedAt: shell.updatedAt,
    attention: threadAttention({ ...shell, lastVisitedAt: lastVisitedAt(shell) }),
    working: isThreadWorking(shell),
    lastRunAt: shell.latestRun?.requestedAt ?? shell.latestRun?.startedAt ?? null,
  };
}

/** Threads and opportunities group under their customer, a contact or an account: one place per customer. */
function groupKeyOf(key: ThreadRecordKey, detail: RecordDetail | null): string {
  const customerId = key.entity === "opportunity" ? detail?.customerId : key.id;
  return customerId === undefined
    ? threadRecordKeyOf(key)
    : `${key.host.toLowerCase()}\u0000${customerId.toLowerCase()}`;
}

const later = (left: string | null, right: string | null) =>
  left === null ? right : right === null ? left : left > right ? left : right;

export function buildWorkList(input: {
  readonly owned: ReadonlyArray<OwnedRecord>;
  readonly shells: ReadonlyArray<WorkShell>;
  readonly lastVisitedAt: (thread: WorkShell) => string | undefined;
  readonly snoozes: ReadonlyArray<CustomerSnooze>;
  readonly now: number;
}): WorkList {
  const records = new Map<
    string,
    { record: ThreadRecordKey & { title: string }; detail: RecordDetail | null }
  >();
  for (const owned of input.owned) {
    records.set(threadRecordKeyOf(owned), {
      record: { ...owned, title: owned.detail.title },
      detail: owned.detail,
    });
  }

  const threadsByRecord = new Map<string, WorkThread[]>();
  const stepsByRecord = new Map<string, WorkNextStep>();
  const factsByRecord = new Map<string, WorkFacts>();
  for (const shell of input.shells) {
    if (shell.archivedAt !== null || !shell.records?.length) continue;
    const thread = workThreadOf(shell, input.lastVisitedAt);
    for (const link of shell.records) {
      const key = threadRecordKeyOf(link);
      if (!records.has(key)) records.set(key, { record: link, detail: null });
      threadsByRecord.set(key, [...(threadsByRecord.get(key) ?? []), thread]);
      const step = nextStepOf(link, shell.title);
      const current = stepsByRecord.get(key);
      if (step !== null && (current === undefined || step.at > current.at)) {
        stepsByRecord.set(key, step);
      }
      const facts = factsOf(link);
      const currentFacts = factsByRecord.get(key);
      if (facts !== null && (currentFacts === undefined || facts.at > currentFacts.at)) {
        factsByRecord.set(key, facts);
      }
    }
  }

  const groups = new Map<
    string,
    { threads: Map<string, WorkThread>; step: WorkNextStep | null; facts: WorkFacts | null }
  >();
  for (const [key, { record, detail }] of records) {
    const groupKey = groupKeyOf(record, detail);
    const group = groups.get(groupKey) ?? { threads: new Map(), step: null, facts: null };
    for (const thread of threadsByRecord.get(key) ?? []) {
      group.threads.set(`${thread.environmentId}:${thread.threadId}`, thread);
    }
    const step = stepsByRecord.get(key);
    if (step !== undefined && (group.step === null || step.at > group.step.at)) group.step = step;
    const facts = factsByRecord.get(key);
    if (facts !== undefined && (group.facts === null || facts.at > group.facts.at)) {
      group.facts = facts;
    }
    groups.set(groupKey, group);
  }

  const snoozes = new Map(input.snoozes.map((snooze) => [threadRecordKeyOf(snooze), snooze]));
  const items: WorkItem[] = [];
  for (const [key, { record, detail }] of records) {
    const group = groups.get(groupKeyOf(record, detail));
    const threads = [...(group?.threads.values() ?? [])].toSorted((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    const item = {
      key,
      record,
      detail,
      threads,
      nextStep: group?.step ?? null,
      facts: group?.facts ?? null,
      lastActivityAt: later(detail?.modifiedAt ?? null, threads[0]?.updatedAt ?? null),
    };
    items.push({ ...item, snooze: snoozeOf(snoozes.get(key), item, input.now) });
  }
  return rankWorkList(dedupeCustomers(items), input.now);
}

function snoozeOf(
  snooze: CustomerSnooze | undefined,
  item: Pick<WorkItem, "detail" | "threads">,
  now: number,
): WorkSnooze | null {
  if (snooze === undefined) return null;
  if (snooze.until !== null) {
    return now < Date.parse(snooze.until)
      ? { kind: "snoozed", until: snooze.until }
      : { kind: "back" };
  }
  const at = snooze.snoozedAt;
  const close = closeDateMs(item);
  const comesDue = close === null ? null : close - DUE_WINDOW_DAYS * DAY_MS;
  const somethingNew =
    (item.detail?.modifiedAt !== undefined &&
      Date.parse(item.detail.modifiedAt) > Date.parse(at)) ||
    item.threads.some((thread) => thread.lastRunAt !== null && thread.lastRunAt > at) ||
    // Only a close date that came due since; one already due when set aside stays done.
    (comesDue !== null && comesDue > Date.parse(at) && now >= comesDue);
  return somethingNew ? { kind: "back" } : { kind: "done", at };
}

/** "Done for now" already covers an open-ended snooze, so customers get only timed ones. */
export function customerSnoozePresets<P extends { readonly id: string }>(
  presets: ReadonlyArray<P>,
): ReadonlyArray<P> {
  return presets.filter((preset) => preset.id !== "indefinite");
}

/** Set aside and nothing about it needs the rep right now. */
function isSetAside(item: WorkItem): boolean {
  return (
    (item.snooze?.kind === "snoozed" || item.snooze?.kind === "done") &&
    !item.threads.some((thread) => thread.attention !== null || thread.working)
  );
}

function nextStepOf(link: ThreadRecordLink, threadTitle: string): WorkNextStep | null {
  if (link.nextStep === undefined) return null;
  return { text: link.nextStep, at: link.nextStepAt ?? link.linkedAt, threadTitle };
}

function factsOf(link: ThreadRecordLink): WorkFacts | null {
  if (!link.facts?.length) return null;
  return { items: link.facts, at: link.factsAt ?? link.linkedAt };
}

/** A customer with an open opportunity is worked through the opportunity, so it isn't listed twice. */
function dedupeCustomers(items: ReadonlyArray<WorkItem>): ReadonlyArray<WorkItem> {
  const customersWithOpportunities = new Set(
    items.flatMap((item) =>
      item.record.entity === "opportunity" && item.detail?.customerId
        ? [`${item.record.host}\u0000${item.detail.customerId}`]
        : [],
    ),
  );
  return items.filter(
    (item) =>
      item.record.entity === "opportunity" ||
      !customersWithOpportunities.has(`${item.record.host}\u0000${item.record.id}`),
  );
}

/** The customer's name, which leads everywhere: reps think in customers, not CRM records. */
export function customerOf(item: Pick<WorkItem, "record" | "detail">): string {
  return item.detail?.customer ?? item.record.title;
}

/** The one reason this customer needs the rep now, most pressing first. */
export type WhyNow =
  | { readonly kind: "attention"; readonly attention: ThreadAttention }
  | { readonly kind: "back" }
  | { readonly kind: "step"; readonly text: string }
  | { readonly kind: "closes"; readonly days: number }
  | { readonly kind: "quiet"; readonly days: number };

export function whyNow(item: WorkItem, now: number): WhyNow | null {
  const attention = mostUrgent(item.threads);
  if (attention !== null) return { kind: "attention", attention };
  if (item.snooze?.kind === "back") return { kind: "back" };
  if (item.nextStep !== null) return { kind: "step", text: item.nextStep.text };
  const close = closeDateMs(item);
  if (close !== null && close - now <= DUE_WINDOW_DAYS * DAY_MS) {
    return { kind: "closes", days: Math.ceil((close - now) / DAY_MS) };
  }
  const last = item.lastActivityAt === null ? NaN : Date.parse(item.lastActivityAt);
  if (!Number.isNaN(last) && now - last >= QUIET_AFTER_DAYS * DAY_MS) {
    return { kind: "quiet", days: Math.floor((now - last) / DAY_MS) };
  }
  return null;
}

/** The conversation the account opens on: the one that needs the rep, else the latest. */
export function openingThread(item: WorkItem): WorkThread | null {
  const attention = mostUrgent(item.threads);
  return (
    (attention === null
      ? undefined
      : item.threads.find((thread) => thread.attention === attention)) ??
    item.threads[0] ??
    null
  );
}

function closeDateMs(item: Pick<WorkItem, "detail">): number | null {
  const closeDate = item.detail?.closeDate;
  if (closeDate === undefined) return null;
  const ms = Date.parse(`${closeDate.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

function sectionOf(item: WorkItem, now: number): WorkSection {
  if (item.threads.some((thread) => thread.attention !== null)) return "waiting";
  const close = closeDateMs(item);
  if (close !== null && close - now <= DUE_WINDOW_DAYS * DAY_MS) return "due";
  const last = item.lastActivityAt === null ? null : Date.parse(item.lastActivityAt);
  if (last === null || Number.isNaN(last) || now - last >= QUIET_AFTER_DAYS * DAY_MS) {
    return "quiet";
  }
  return "book";
}

function rankWorkList(all: ReadonlyArray<WorkItem>, now: number): WorkList {
  const items = all.filter((item) => !isSetAside(item));
  const setAside = all.filter(isSetAside);
  const bySection: Record<WorkSection, WorkItem[]> = { waiting: [], due: [], quiet: [], book: [] };
  for (const item of items) bySection[sectionOf(item, now)].push(item);
  const byActivity = (a: WorkItem, b: WorkItem) =>
    (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? "");
  const byClose = (a: WorkItem, b: WorkItem) =>
    (closeDateMs(a) ?? Infinity) - (closeDateMs(b) ?? Infinity);
  const byUrgency = (a: WorkItem, b: WorkItem) =>
    ATTENTION_ORDER.indexOf(mostUrgent(a.threads) ?? "result") -
      ATTENTION_ORDER.indexOf(mostUrgent(b.threads) ?? "result") || byActivity(a, b);
  const sorted: Record<WorkSection, WorkItem[]> = {
    waiting: bySection.waiting.toSorted(byUrgency),
    due: bySection.due.toSorted(byClose),
    // Longest silence first: the oldest touch is the one slipping away.
    quiet: bySection.quiet.toSorted((a, b) => -byActivity(a, b)),
    book: bySection.book.toSorted((a, b) => byClose(a, b) || byActivity(a, b)),
  };
  const order: ReadonlyArray<WorkSection> = ["waiting", "due", "quiet", "book"];
  const backFirst = (list: ReadonlyArray<WorkItem>) => [
    ...list.filter((item) => item.snooze?.kind === "back"),
    ...list.filter((item) => item.snooze?.kind !== "back"),
  ];
  const until = (item: WorkItem) => (item.snooze?.kind === "snoozed" ? item.snooze.until : "");
  const doneAt = (item: WorkItem) => (item.snooze?.kind === "done" ? item.snooze.at : "");
  return {
    sections: order
      .filter((section) => sorted[section].length > 0)
      .map((section) => ({ section, items: backFirst(sorted[section]) })),
    count: items.length,
    snoozed: setAside
      .filter((item) => item.snooze?.kind === "snoozed")
      .toSorted((a, b) => until(a).localeCompare(until(b))),
    done: setAside
      .filter((item) => item.snooze?.kind === "done")
      .toSorted((a, b) => doneAt(b).localeCompare(doneAt(a))),
  };
}

/** Where work sits in the rail: what needs the user, what the agent is doing, what comes next. */
export type RailGroup = "waiting" | "working" | "next" | "other" | "snoozed" | "done";

export type RailEntry =
  | { readonly kind: "customer"; readonly item: WorkItem }
  | { readonly kind: "thread"; readonly thread: WorkThread };

export interface Rail {
  readonly groups: ReadonlyArray<{
    readonly group: RailGroup;
    readonly entries: ReadonlyArray<RailEntry>;
  }>;
}

/** Conversations about no customer; older ones stay one search away. */
const OTHER_LIMIT = 15;

/**
 * The work rail: customers and conversations about nothing in particular, side by side.
 * Agents' own child threads and workflow runs belong to the work that started them.
 */
export function buildRail(input: {
  readonly list: WorkList;
  readonly shells: ReadonlyArray<WorkShell>;
  readonly lastVisitedAt: (thread: WorkShell) => string | undefined;
  /** Routine briefs, opened from Today; they join the rail only when they need the rep. */
  readonly briefThreadIds?: ReadonlySet<string>;
}): Rail {
  const groups: Record<RailGroup, RailEntry[]> = {
    waiting: [],
    working: [],
    next: [],
    other: [],
    snoozed: input.list.snoozed.map((item) => ({ kind: "customer", item })),
    done: input.list.done.map((item) => ({ kind: "customer", item })),
  };
  for (const { section, items } of input.list.sections) {
    for (const item of items) {
      const group: RailGroup =
        section === "waiting"
          ? "waiting"
          : item.threads.some((thread) => thread.working)
            ? "working"
            : "next";
      groups[group].push({ kind: "customer", item });
    }
  }
  const loose = input.shells
    .filter(
      (shell) =>
        shell.archivedAt === null &&
        !shell.records?.length &&
        !shell.linkOrigin &&
        !shell.workflowRun,
    )
    .map((shell) => workThreadOf(shell, input.lastVisitedAt))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  let others = 0;
  for (const thread of loose) {
    if (thread.attention !== null) groups.waiting.push({ kind: "thread", thread });
    else if (thread.working) groups.working.push({ kind: "thread", thread });
    else if (input.briefThreadIds?.has(thread.threadId)) continue;
    else if (others++ < OTHER_LIMIT) groups.other.push({ kind: "thread", thread });
  }
  // Customers back from a snooze lead Up next, whichever section they ranked in.
  groups.next = [
    ...groups.next.filter(
      (entry) => entry.kind === "customer" && entry.item.snooze?.kind === "back",
    ),
    ...groups.next.filter(
      (entry) => entry.kind !== "customer" || entry.item.snooze?.kind !== "back",
    ),
  ];
  const order: ReadonlyArray<RailGroup> = [
    "waiting",
    "working",
    "next",
    "other",
    "snoozed",
    "done",
  ];
  return {
    groups: order
      .filter((group) => groups[group].length > 0)
      .map((group) => ({ group, entries: groups[group] })),
  };
}

/** The customer a thread belongs to, for the header above its conversation. */
export function customerOfThread(
  list: WorkList,
  thread: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId },
): WorkItem | null {
  for (const items of [...list.sections.map((section) => section.items), list.snoozed, list.done]) {
    for (const item of items) {
      if (
        item.threads.some(
          (candidate) =>
            candidate.environmentId === thread.environmentId &&
            candidate.threadId === thread.threadId,
        )
      )
        return item;
    }
  }
  return null;
}

/** The customer's name in the URL: readable, and unique across one rep's book. */
export function customerParamOf(item: Pick<WorkItem, "record">): string {
  return `${item.record.entity}:${item.record.id.toLowerCase()}`;
}
