import {
  EnvironmentId,
  RunId,
  ThreadId,
  type CustomerSnooze,
  type OwnedRecord,
  type ThreadRecordLink,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildRail,
  type RailGroup,
  buildWorkList,
  openingThread,
  whyNow,
  type WorkShell,
} from "./accountsWorkspace.logic";

const HOST = "club.crm.dynamics.com";
const ENV = EnvironmentId.make("local");
const NOW = Date.parse("2026-12-12T12:00:00Z");
const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function opportunity(n: number, detail: Partial<OwnedRecord["detail"]> = {}): OwnedRecord {
  return {
    source: "dynamics",
    host: HOST,
    entity: "opportunity",
    id: guid(n),
    detail: {
      title: `Renewal ${n}`,
      url: "https://example.test",
      modifiedAt: "2026-12-10T00:00:00Z",
      ...detail,
    },
  };
}

function contact(n: number, detail: Partial<OwnedRecord["detail"]> = {}): OwnedRecord {
  return {
    ...opportunity(n, detail),
    entity: "contact",
    detail: {
      title: `Contact ${n}`,
      url: "https://example.test",
      modifiedAt: "2026-12-10T00:00:00Z",
      ...detail,
    },
  };
}

function link(record: OwnedRecord, extra: Partial<ThreadRecordLink> = {}): ThreadRecordLink {
  return {
    source: "dynamics",
    host: HOST,
    entity: record.entity,
    id: record.id,
    title: record.detail.title,
    linkedBy: "manual",
    linkedAt: "2026-12-01T00:00:00Z",
    ...extra,
  };
}

function shell(
  id: string,
  records: ReadonlyArray<ThreadRecordLink>,
  extra: Partial<WorkShell> = {},
): WorkShell {
  return {
    environmentId: ENV,
    id: ThreadId.make(id),
    title: `Thread ${id}`,
    updatedAt: "2026-12-11T00:00:00Z",
    archivedAt: null,
    records,
    lastVisitedAt: "2026-12-11T12:00:00Z",
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    latestRun: null,
    hasActionableProposedPlan: false,
    interactionMode: "default",
    runtime: null,
    linkOrigin: null,
    workflowRun: null,
    ...extra,
  };
}

const build = (
  owned: ReadonlyArray<OwnedRecord>,
  shells: ReadonlyArray<WorkShell> = [],
  snoozes: ReadonlyArray<CustomerSnooze> = [],
  now = NOW,
) =>
  buildWorkList({
    owned,
    shells,
    lastVisitedAt: (s) => s.lastVisitedAt ?? undefined,
    snoozes,
    now,
  });

const snoozed = (record: OwnedRecord, until: string | null): CustomerSnooze => ({
  source: record.source,
  host: record.host,
  entity: record.entity,
  id: record.id,
  until,
  snoozedAt: "2026-12-12T11:00:00Z",
});

const names = (items: ReadonlyArray<{ readonly record: { readonly title: string } }>) =>
  items.map((item) => item.record.title);

const sections = (list: ReturnType<typeof build>) =>
  Object.fromEntries(
    list.sections.map((s) => [s.section, s.items.map((item) => item.record.title)]),
  );

describe("buildWorkList", () => {
  it("ranks a rep's day: what needs them, renewals by deadline, then customers going quiet", () => {
    const approval = opportunity(1, { closeDate: "2027-03-01" });
    const dueLater = opportunity(2, { closeDate: "2027-01-20" });
    const dueSoon = opportunity(3, { closeDate: "2026-12-20" });
    const quiet = opportunity(4, { modifiedAt: "2026-11-01T00:00:00Z" });
    const fine = opportunity(5, { closeDate: "2027-06-01" });
    const list = build(
      [approval, dueLater, dueSoon, quiet, fine],
      [shell("a", [link(approval)], { hasPendingApprovals: true })],
    );
    expect(sections(list)).toEqual({
      waiting: ["Renewal 1"],
      due: ["Renewal 3", "Renewal 2"],
      quiet: ["Renewal 4"],
      book: ["Renewal 5"],
    });
  });

  it("gathers a contact's conversations, next step and facts onto its opportunity", () => {
    const customer = contact(10);
    const renewal = opportunity(11, { customerId: customer.id, closeDate: "2027-05-01" });
    const list = build(
      [customer, renewal],
      [
        shell("old", [
          link(customer, {
            nextStep: "Send seat map",
            nextStepAt: "2026-12-01T00:00:00Z",
            facts: [{ label: "Seats", value: "Sec 112, 4 seats", source: "Jump" }],
            factsAt: "2026-12-01T00:00:00Z",
          }),
        ]),
        shell("new", [
          link(renewal, { nextStep: "Call Dana Tue", nextStepAt: "2026-12-10T00:00:00Z" }),
        ]),
      ],
    );
    const items = list.sections.flatMap((s) => s.items);
    expect(items.map((item) => item.record.title)).toEqual(["Renewal 11"]);
    expect(items[0]?.threads.map((t) => t.title)).toEqual(["Thread old", "Thread new"]);
    expect(items[0]?.nextStep?.text).toBe("Call Dana Tue");
    expect(items[0]?.facts?.items.map((fact) => fact.value)).toEqual(["Sec 112, 4 seats"]);
  });

  it("keeps records linked in conversations even when Dynamics lists nothing", () => {
    const other = opportunity(20);
    const list = build(
      [],
      [
        shell("done", [link(other)], {
          latestRun: {
            runId: RunId.make("run"),
            status: "completed",
            requestedAt: null,
            startedAt: null,
            completedAt: "2026-12-12T11:00:00Z",
            assistantMessageId: null,
          },
        }),
      ],
    );
    expect(sections(list)).toEqual({ waiting: ["Renewal 20"] });
    expect(list.sections[0]?.items[0]?.threads[0]?.attention).toBe("result");
  });

  it("gives each customer one reason to act and opens the conversation that needs the rep", () => {
    const renewal = opportunity(1, { closeDate: "2026-12-24" });
    const quiet = opportunity(2, { modifiedAt: "2026-11-01T00:00:00Z" });
    const items = build(
      [renewal, quiet],
      [
        shell("latest", [link(renewal)], { updatedAt: "2026-12-11T10:00:00Z" }),
        shell("asking", [link(renewal)], {
          updatedAt: "2026-12-10T00:00:00Z",
          hasPendingUserInput: true,
        }),
      ],
    ).sections.flatMap((section) => section.items);
    const renewalItem = items.find((item) => item.record.id === renewal.id)!;
    const quietItem = items.find((item) => item.record.id === quiet.id)!;

    expect(whyNow(renewalItem, NOW)).toEqual({ kind: "attention", attention: "input" });
    expect(whyNow({ ...renewalItem, threads: [] }, NOW)).toEqual({ kind: "closes", days: 12 });
    expect(whyNow(quietItem, NOW)).toEqual({ kind: "quiet", days: 41 });
    expect(openingThread(renewalItem)?.threadId).toBe("asking");
  });
});

describe("customer snoozes", () => {
  it("sets customers aside until their time or something new, but never hides work for the rep", () => {
    // Already due when marked done, so the close date alone does not bring it back.
    const dueSoon = opportunity(1, { closeDate: "2026-12-22" });
    const later = opportunity(2, { closeDate: "2027-03-01" });
    const changed = opportunity(3, { modifiedAt: "2026-12-12T11:30:00Z" });
    const asking = opportunity(4);
    const owned = [dueSoon, later, changed, asking];
    const snoozes = [
      snoozed(dueSoon, null),
      snoozed(later, "2026-12-12T13:00:00Z"),
      snoozed(changed, null),
      snoozed(asking, "2026-12-13T09:00:00Z"),
    ];
    const shells = [shell("ask", [link(asking)], { hasPendingUserInput: true })];

    const list = build(owned, shells, snoozes);
    expect(names(list.done)).toEqual(["Renewal 1"]);
    expect(names(list.snoozed)).toEqual(["Renewal 2"]);
    expect(sections(list)).toEqual({ waiting: ["Renewal 4"], book: ["Renewal 3"] });
    expect(whyNow(list.sections[1]!.items[0]!, NOW)).toEqual({ kind: "back" });

    const afterWake = build(owned, shells, snoozes, Date.parse("2026-12-12T13:30:00Z"));
    expect(names(afterWake.snoozed)).toEqual([]);
    expect(sections(afterWake)).toEqual({
      waiting: ["Renewal 4"],
      book: ["Renewal 2", "Renewal 3"],
    });

    const dueNow = opportunity(5, { closeDate: "2026-12-20" });
    const wokenList = build(
      [...owned, dueNow],
      shells,
      snoozes,
      Date.parse("2026-12-12T13:30:00Z"),
    );
    const next = buildRail({ list: wokenList, shells, lastVisitedAt: () => undefined }).groups.find(
      (group) => group.group === "next",
    );
    expect(
      next?.entries.map((entry) => (entry.kind === "customer" ? entry.item.record.title : "")),
    ).toEqual(["Renewal 2", "Renewal 3", "Renewal 5"]);
  });
});

describe("buildRail", () => {
  it("puts customers and loose conversations side by side by what they need", () => {
    const waiting = opportunity(30, { closeDate: "2027-03-01" });
    const busy = opportunity(31, { closeDate: "2026-12-20" });
    const next = opportunity(32, { closeDate: "2026-12-25" });
    const shells = [
      shell("w", [link(waiting)], { hasPendingUserInput: true }),
      shell("b", [link(busy)], { remoteWorking: true }),
      shell("loose-asks", [], { hasPendingApprovals: true }),
      shell("loose-old", [], { updatedAt: "2026-12-01T00:00:00Z" }),
      shell("loose-new", [], { updatedAt: "2026-12-11T06:00:00Z" }),
      shell("child", [], { linkOrigin: { label: "parent" } as WorkShell["linkOrigin"] }),
    ];
    const list = build([waiting, busy, next], shells);
    const rail = buildRail({ list, shells, lastVisitedAt: (s) => s.lastVisitedAt ?? undefined });
    expect(
      Object.fromEntries(
        rail.groups.map(({ group, entries }) => [
          group,
          entries.map((entry) =>
            entry.kind === "customer" ? entry.item.record.title : entry.thread.title,
          ),
        ]),
      ),
    ).toEqual({
      waiting: ["Renewal 30", "Thread loose-asks"],
      working: ["Renewal 31"],
      next: ["Renewal 32"],
      other: ["Thread loose-new", "Thread loose-old"],
    });

    // A routine's brief opens from Today, unless it needs the rep.
    const briefs = buildRail({
      list,
      shells,
      lastVisitedAt: (s) => s.lastVisitedAt ?? undefined,
      briefThreadIds: new Set(["loose-old", "loose-asks"]),
    });
    const titles = (group: RailGroup) =>
      briefs.groups
        .find((entry) => entry.group === group)
        ?.entries.map((entry) => (entry.kind === "thread" ? entry.thread.title : null));
    expect(titles("other")).toEqual(["Thread loose-new"]);
    expect(titles("waiting")).toContain("Thread loose-asks");
  });
});
