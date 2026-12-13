import { ThreadId, type OwnedRecord, type ThreadRecordLink } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import { endOfDay, pickTodos, type TodoThread } from "./RecordTodos.ts";

const UTC = DateTime.zoneMakeNamedUnsafe("UTC");
const NOW = Date.parse("2026-12-10T15:00:00Z");
const DAY = 86_400_000;
const host = "club.crm.dynamics.com";
const isoAt = (ms: number) => DateTime.formatIso(DateTime.makeUnsafe(ms));

const contact = (id: string, name: string, modifiedDaysAgo: number): OwnedRecord => ({
  source: "dynamics",
  host,
  entity: "contact",
  id,
  detail: {
    title: name,
    url: `https://${host}/${id}`,
    email: `${id}@fans.test`,
    modifiedAt: isoAt(NOW - modifiedDaysAgo * DAY),
  },
});

const renewal = (id: string, customerId: string, name: string, closeInDays: number) =>
  ({
    source: "dynamics",
    host,
    entity: "opportunity",
    id,
    detail: {
      title: `${name} 2027 renewal`,
      url: `https://${host}/${id}`,
      customer: name,
      customerId,
      closeDate: isoAt(NOW + closeInDays * DAY).slice(0, 10),
      modifiedAt: isoAt(NOW - DAY),
    },
  }) satisfies OwnedRecord;

const thread = (
  id: string,
  link: Partial<ThreadRecordLink> & Pick<ThreadRecordLink, "entity" | "id">,
  options: {
    readonly ranHoursAgo?: number;
    readonly busy?: boolean;
    /** Started by an agent's play; `repWroteHoursAgo` is when the rep replied in it, if ever. */
    readonly agent?: boolean;
    readonly repWroteHoursAgo?: number;
  } = {},
): TodoThread => {
  const ranAt = NOW - (options.ranHoursAgo ?? 72) * 3_600_000;
  const repWroteAt =
    options.repWroteHoursAgo !== undefined
      ? NOW - options.repWroteHoursAgo * 3_600_000
      : options.agent
        ? null
        : ranAt;
  return {
    id: ThreadId.make(id),
    records: [
      {
        source: "dynamics",
        host,
        title: "x",
        linkedBy: "agent",
        linkedAt: "2026-12-01T00:00:00Z",
        ...link,
      },
    ],
    updatedAt: ranAt,
    lastRunAt: ranAt,
    busy: options.busy ?? false,
    agentOnly: options.agent === true && options.repWroteHoursAgo === undefined,
    repWroteAt,
  };
};

const pick = (input: Partial<Parameters<typeof pickTodos>[0]>) =>
  pickTodos({
    owned: [],
    threads: [],
    snoozes: [],
    day: "tomorrow",
    now: NOW,
    zone: UTC,
    ...input,
  });

describe("pickTodos", () => {
  it("ranks a next step over a renewal over a quiet customer, each with the play that fits", () => {
    const todos = pick({
      owned: [
        contact("c1", "Dana", 30),
        contact("c2", "Eli", 2),
        renewal("o2", "c2", "Eli", 20),
        contact("c3", "Flo", 3),
      ],
      threads: [thread("t3", { entity: "contact", id: "c3", nextStep: "Call about Sec 112" })],
    });
    expect(todos.map((todo) => [todo.customer, todo.reason, todo.suggestedPlay])).toEqual([
      ["Flo", "nextStep", "prep"],
      ["Eli", "closes", "renewal"],
      ["Dana", "quiet", "followUp"],
    ]);
    // A customer with a renewal is worked through the opportunity, with the contact's email.
    expect(todos[1]?.record.entity).toBe("opportunity");
    expect(todos[1]?.email).toBe("c2@fans.test");
  });

  it("leaves out customers being worked, worked in the last day, or set aside past tomorrow", () => {
    const todos = pick({
      owned: [
        contact("busy", "Busy", 30),
        contact("recent", "Recent", 30),
        contact("done", "Done", 30),
        contact("later", "Later", 30),
        contact("back", "Back", 2),
      ],
      threads: [
        thread("t1", { entity: "contact", id: "busy" }, { busy: true }),
        thread("t2", { entity: "contact", id: "recent" }, { ranHoursAgo: 4 }),
      ],
      snoozes: [
        {
          source: "dynamics",
          host,
          entity: "contact",
          id: "done",
          until: null,
          snoozedAt: "2026-12-09T00:00:00Z",
        },
        {
          source: "dynamics",
          host,
          entity: "contact",
          id: "later",
          until: "2026-12-20T00:00:00Z",
          snoozedAt: "2026-12-09T00:00:00Z",
        },
        {
          source: "dynamics",
          host,
          entity: "contact",
          id: "back",
          until: "2026-12-11T09:00:00Z",
          snoozedAt: "2026-12-09T00:00:00Z",
        },
      ],
    });
    expect(todos.map((todo) => [todo.customer, todo.reason])).toEqual([["Back", "returns"]]);
  });

  it("moves on the next night instead of prepping the same customers again", () => {
    const owned = [
      contact("c2", "Eli", 5),
      renewal("o2", "c2", "Eli", 20),
      contact("c3", "Flo", 5),
      contact("c4", "Gus", 30),
      contact("c5", "Hal", 5),
      // An account's renewal: no contact, so no email to find the fan in Jump.
      renewal("o9", "a9", "Trey Research", 5),
    ];
    const lastNight = { ranHoursAgo: 24, agent: true } as const;
    const todos = pick({
      owned,
      threads: [
        thread("p2", { entity: "opportunity", id: "o2", nextStep: "Offer Sec 112" }, lastNight),
        thread("p3", { entity: "contact", id: "c3", nextStep: "Call Flo" }, lastNight),
        // The rep answered in Hal's prep, so the next step it left is theirs to do.
        thread(
          "p5",
          { entity: "contact", id: "c5", nextStep: "Send Hal the seat map" },
          { ...lastNight, repWroteHoursAgo: 20 },
        ),
      ],
    });
    expect(todos.map((todo) => [todo.customer, todo.reason])).toEqual([
      ["Hal", "nextStep"],
      ["Gus", "quiet"],
    ]);
  });

  it("ends tomorrow at the second midnight in the zone", () => {
    expect(isoAt(endOfDay("tomorrow", NOW, UTC))).toBe("2026-12-12T00:00:00.000Z");
    expect(isoAt(endOfDay("today", NOW, UTC))).toBe("2026-12-11T00:00:00.000Z");
  });
});
