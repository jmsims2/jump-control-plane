import { createFileRoute } from "@tanstack/react-router";

import { CustomerStartPage } from "../components/records/AccountsPage";

interface AccountsSearch {
  readonly customer?: string;
}

function AccountsRouteView() {
  const { customer } = Route.useSearch();
  return <CustomerStartPage customerKey={customer} />;
}

export const Route = createFileRoute("/_chat/accounts")({
  validateSearch: (raw: Record<string, unknown>): AccountsSearch =>
    typeof raw.customer === "string" && raw.customer !== "" ? { customer: raw.customer } : {},
  component: AccountsRouteView,
});
