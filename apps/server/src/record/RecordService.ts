/**
 * Business records linked to threads, read live from the CRM they live in. Dynamics 365 is read
 * through the Dataverse Web API with the token T3 holds for the org's Dataverse MCP connector:
 * Dataverse accepts that token on its own host, so the user signs in once.
 *
 * @module record/RecordService
 */
import {
  RecordReadError,
  type RecordDetail,
  type RecordEntity,
  type RecordStageCategory,
  type ThreadRecordKey,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import * as McpClientOAuth from "../mcp/McpClientOAuth.ts";
import { resolveAgentTools } from "../mcp/resolveAgentTools.ts";
import { dynamicsHostOf } from "./dynamicsHost.ts";
import * as ServerSettings from "../serverSettings.ts";

export class RecordService extends Context.Service<
  RecordService,
  {
    readonly read: (key: ThreadRecordKey) => Effect.Effect<RecordDetail, RecordReadError>;
    /** The host of the only Dynamics connector, for callers that name none. */
    readonly defaultHost: Effect.Effect<string, RecordReadError>;
  }
>()("t3/record/RecordService") {}

const REQUEST_TIMEOUT = Duration.seconds(15);
const FORMATTED = "@OData.Community.Display.V1.FormattedValue";

const ENTITY_QUERY: Record<RecordEntity, { readonly set: string; readonly select: string }> = {
  account: { set: "accounts", select: "name,_ownerid_value" },
  opportunity: {
    set: "opportunities",
    select:
      "name,stepname,statecode,estimatedclosedate,estimatedvalue,_ownerid_value,_parentaccountid_value",
  },
};

const STATE_CATEGORY: Record<number, RecordStageCategory> = { 0: "open", 1: "won", 2: "lost" };

const DataverseRow = Schema.Record(Schema.String, Schema.Unknown);
const decodeRow = Schema.decodeUnknownOption(Schema.fromJsonString(DataverseRow));

const text = (row: Readonly<Record<string, unknown>>, field: string): string | undefined => {
  const value = row[field];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
};

/** Exported for tests: one Web API row as the thread's record row shows it. */
export function recordDetailOf(
  key: ThreadRecordKey,
  row: Readonly<Record<string, unknown>>,
): RecordDetail | undefined {
  const title = text(row, "name");
  if (title === undefined) return undefined;
  const owner = text(row, `_ownerid_value${FORMATTED}`);
  const url = `https://${key.host}/main.aspx?pagetype=entityrecord&etn=${key.entity}&id=${key.id}`;
  if (key.entity === "account") return { title, url, ...(owner ? { owner } : {}) };
  const state = row["statecode"];
  const category = typeof state === "number" ? STATE_CATEGORY[state] : undefined;
  const stageName = text(row, "stepname") ?? text(row, `statecode${FORMATTED}`);
  const closeDate = text(row, "estimatedclosedate");
  const amount = text(row, `estimatedvalue${FORMATTED}`);
  const account = text(row, `_parentaccountid_value${FORMATTED}`);
  return {
    title,
    url,
    ...(owner ? { owner } : {}),
    ...(stageName && category ? { stage: { name: stageName, category } } : {}),
    ...(closeDate ? { closeDate } : {}),
    ...(amount ? { amount } : {}),
    ...(account ? { account } : {}),
  };
}

const failure = (reason: RecordReadError["reason"], detail: string) =>
  new RecordReadError({ reason, detail });

const make = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient;
  const settings = yield* Effect.serviceOption(ServerSettings.ServerSettingsService);
  const oauth = yield* Effect.serviceOption(McpClientOAuth.McpClientOAuth);

  const connectors = Effect.gen(function* () {
    if (Option.isNone(settings)) return [];
    const current = yield* settings.value.getSettings.pipe(
      Effect.mapError(() => failure("unreachable", "Couldn't read this environment's settings.")),
    );
    return resolveAgentTools(current, null).servers.flatMap((server) => {
      const host = dynamicsHostOf(server);
      return host === undefined ? [] : [{ server, host }];
    });
  });

  const defaultHost = Effect.gen(function* () {
    const found = yield* connectors;
    const [only, ...others] = found;
    if (only === undefined) {
      return yield* failure("no-connector", "No Dynamics 365 connector is set up.");
    }
    if (others.length > 0) {
      return yield* failure(
        "no-connector",
        `More than one Dynamics 365 connector is set up. Pass host: ${found.map((entry) => entry.host).join(", ")}.`,
      );
    }
    return only.host;
  }).pipe(Effect.withSpan("RecordService.defaultHost"));

  const read = Effect.fn("RecordService.read")(function* (key: ThreadRecordKey) {
    const host = key.host.trim().toLowerCase();
    const connector = (yield* connectors).find((entry) => entry.host === host);
    if (connector === undefined) {
      return yield* failure("no-connector", `No Dynamics 365 connector is set up for ${host}.`);
    }
    const token = Option.isNone(oauth)
      ? undefined
      : yield* oauth.value.accessToken(connector.server);
    if (token === undefined) {
      return yield* failure("signed-out", "Sign in to Dynamics 365 in Settings → Tools.");
    }
    const query = ENTITY_QUERY[key.entity];
    // The host is the connector's own, so its token never goes anywhere it wasn't issued for.
    const request = HttpClientRequest.get(
      `https://${host}/api/data/v9.2/${query.set}(${key.id})?$select=${query.select}`,
    ).pipe(
      HttpClientRequest.bearerToken(token),
      HttpClientRequest.acceptJson,
      HttpClientRequest.setHeaders({
        "OData-Version": "4.0",
        "OData-MaxVersion": "4.0",
        Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue"',
      }),
    );
    const response = yield* http.execute(request).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
      Effect.provideService(HttpClient.TracerPropagationEnabled, false),
      Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
      Effect.flatMap((res) => res.text.pipe(Effect.map((body) => ({ status: res.status, body })))),
      Effect.timeout(REQUEST_TIMEOUT),
      Effect.mapError(() => failure("unreachable", `Couldn't reach Dynamics 365 at ${host}.`)),
    );
    if (response.status === 404) {
      return yield* failure("not-found", `That ${key.entity} wasn't found in Dynamics 365.`);
    }
    if (response.status === 401 || response.status === 403) {
      return yield* failure("signed-out", "Dynamics 365 refused the sign-in. Sign in again.");
    }
    const row = response.status === 200 ? decodeRow(response.body) : Option.none();
    const detail = Option.isSome(row) ? recordDetailOf({ ...key, host }, row.value) : undefined;
    if (detail === undefined) {
      return yield* failure("unreachable", `Dynamics 365 answered ${response.status}.`);
    }
    return detail;
  });

  return RecordService.of({ read, defaultHost });
});

export const layer = Layer.effect(RecordService, make);
