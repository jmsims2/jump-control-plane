import { McpServerName } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";

import { dynamicsHostOf } from "./dynamicsHost.ts";
import { recordDetailOf } from "./RecordService.ts";

const FORMATTED = "@OData.Community.Display.V1.FormattedValue";
const id = "e90a0493-e8f0-ea11-a815-000d3a1b14a2";
const key = { source: "dynamics", host: "acme.crm.dynamics.com", id } as const;

describe("recordDetailOf", () => {
  it("shows an opportunity's stage, owner, close date, value and customer as Dynamics formats them", () => {
    expect(
      recordDetailOf(
        { ...key, entity: "opportunity" },
        {
          name: "18 coffee makers",
          stepname: "4-Close",
          statecode: 0,
          [`statecode${FORMATTED}`]: "Open",
          estimatedclosedate: "2026-12-09",
          [`estimatedvalue${FORMATTED}`]: "$30,582.00",
          [`_ownerid_value${FORMATTED}`]: "Dana Doyle",
          [`_customerid_value${FORMATTED}`]: "Northwind Traders",
          _customerid_value: "B1C2D3E4-0000-4000-8000-000000000001",
          modifiedon: "2026-11-30T15:04:05Z",
        },
      ),
    ).toEqual({
      title: "18 coffee makers",
      url: `https://acme.crm.dynamics.com/main.aspx?pagetype=entityrecord&etn=opportunity&id=${id}`,
      owner: "Dana Doyle",
      stage: { name: "4-Close", category: "open" },
      closeDate: "2026-12-09",
      amount: "$30,582.00",
      customer: "Northwind Traders",
      customerId: "b1c2d3e4-0000-4000-8000-000000000001",
      modifiedAt: "2026-11-30T15:04:05Z",
    });
  });

  it("names a closed opportunity by its status when it has no process stage", () => {
    const detail = recordDetailOf(
      { ...key, entity: "opportunity" },
      { name: "Lost deal", stepname: null, statecode: 2, [`statecode${FORMATTED}`]: "Lost" },
    );
    expect(detail?.stage).toEqual({ name: "Lost", category: "lost" });
  });

  it("names a contact by its full name and keeps its email, the key to the fan in Jump", () => {
    expect(
      recordDetailOf(
        { ...key, entity: "contact" },
        { fullname: "Maya Okafor", emailaddress1: "maya@example.com", name: undefined },
      ),
    ).toEqual({
      title: "Maya Okafor",
      url: `https://acme.crm.dynamics.com/main.aspx?pagetype=entityrecord&etn=contact&id=${id}`,
      email: "maya@example.com",
    });
  });

  it("refuses a row with no name rather than linking a blank record", () => {
    expect(recordDetailOf({ ...key, entity: "account" }, { name: "  " })).toBeUndefined();
  });
});

describe("dynamicsHostOf", () => {
  const server = (url: string) => ({
    name: McpServerName.make("dynamics"),
    transport: { type: "http" as const, url, headers: [] },
  });

  it("accepts a Dataverse MCP endpoint in any region", () => {
    expect(dynamicsHostOf(server("https://Acme.crm4.dynamics.com/api/mcp"))).toBe(
      "acme.crm4.dynamics.com",
    );
  });

  it("ignores servers that are not a Dataverse MCP endpoint, so no token goes elsewhere", () => {
    expect(dynamicsHostOf(server("https://acme.crm.dynamics.com.evil.test/api/mcp"))).toBe(
      undefined,
    );
    expect(dynamicsHostOf(server("http://acme.crm.dynamics.com/api/mcp"))).toBe(undefined);
    expect(dynamicsHostOf(server("https://acme.crm.dynamics.com/api/data"))).toBe(undefined);
  });
});
