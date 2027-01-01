import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PerkRevokeButton } from "@/components/platform-analytics/grant-perk-dialog";
import { OwnerShell } from "@/components/platform-analytics/owner-shell";
import { OwnerTable } from "@/components/platform-analytics/owner-table";
import {
  PERK_CATALOGUE,
  PERK_ENFORCEMENT_NOTE,
  PERK_GRANT_DEFINITION,
  PERK_KIND_LABELS,
} from "@/domain/perks";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import { ForbiddenError, UnauthorizedError } from "@/server/dal/errors";
import { countPerkGrants, listPerkGrants } from "@/server/dal/perks-repository";
import { encodeAccountRef } from "@/server/platform-usage/account-ref";
import s from "@/components/platform-analytics/platform-usage.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Owner · Recognition & Perks",
  robots: { index: false, follow: false, nocache: true },
};

const STATE_FILTERS = ["active", "expired", "revoked"] as const;
const PAGE_SIZE = 100;
type StateFilter = (typeof STATE_FILTERS)[number];

const STATE_LABELS: Record<StateFilter, string> = {
  active: "Active",
  expired: "Expired",
  revoked: "Revoked",
};

const grantedDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

function parseState(value: string | string[] | undefined): StateFilter | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return (STATE_FILTERS as readonly string[]).includes(raw ?? "") ? (raw as StateFilter) : null;
}

function stateClass(state: StateFilter): string {
  if (state === "expired") return `${s.badge} ${s.stateExpired}`;
  if (state === "revoked") return `${s.badge} ${s.stateRevoked}`;
  return `${s.badge} ${s.statusActive}`;
}

function perksHref(state: StateFilter | null, page = 1): string {
  const query = new URLSearchParams();
  if (state) query.set("state", state);
  if (page > 1) query.set("page", String(page));
  return query.size ? `/usage-dashboard/perks?${query}` : "/usage-dashboard/perks";
}

function formatInstant(value: string | null): string {
  if (!value) return "Permanent";
  return `${grantedDate.format(new Date(value))} UTC`;
}

export default async function OwnerPerksPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string | string[]; page?: string | string[] }>;
}) {
  const query = (await searchParams) ?? {};
  const stateFilter = parseState(query.state);
  const requested = Number(query.page);
  const { counts, page, pages, visible, ownerName } = await (async () => {
    const { user } = await requirePlatformOwner();
    const at = new Date();
    const counts = await countPerkGrants({ at });
    const pages = Math.max(1, Math.ceil(counts[stateFilter ?? "total"] / PAGE_SIZE));
    const page = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, pages) : 1;
    const visible = await listPerkGrants({
      at, state: stateFilter, offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE,
    });
    return { counts, page, pages, visible, ownerName: user.name };
  })().catch((error: unknown) => {
    if (error instanceof UnauthorizedError) {
      redirect("/login?callbackURL=%2Fusage-dashboard%2Fperks");
    }
    if (error instanceof ForbiddenError) notFound();
    throw error;
  });

  return (
    <OwnerShell active="perks" ownerName={ownerName}>
      <main className={s.consoleContent}>
        <div className={s.intro}>
          <div>
            <h1>Recognition &amp; Perks</h1>
            <p>
              Grant and revoke recorded entitlements. Every grant and revocation is written to the
              owner audit log, and expired or revoked grants stay listed as history.
            </p>
          </div>
        </div>

        <section className={s.card} aria-labelledby="perk-catalogue-title">
          <header className={s.cardHead}>
            <div>
              <span className={s.label}>Catalogue</span>
              <h2 id="perk-catalogue-title">Perk catalogue</h2>
              <p>{PERK_GRANT_DEFINITION}</p>
            </div>
          </header>
          <p className={s.inset}>{PERK_ENFORCEMENT_NOTE}</p>
          <ul className={s.catalogueList}>
            {PERK_CATALOGUE.map((perk) => (
              <li className={s.catalogueItem} key={perk.key}>
                <strong>
                  {perk.label} <span className={s.badge}>{PERK_KIND_LABELS[perk.kind]}</span>
                </strong>
                <small>{perk.description}</small>
              </li>
            ))}
          </ul>
        </section>

        <section className={s.card} aria-labelledby="perk-grants-title">
          <header className={s.cardHead}>
            <div>
              <span className={s.label}>Grants</span>
              <h2 id="perk-grants-title">Granted perks</h2>
              <p>
                Newest first, times in UTC. Grants are made from an{" "}
                <Link className="underline" href="/usage-dashboard/users" prefetch={false}>account profile</Link>.
                Revocation does not deduct RESOLVE from the wallet.
              </p>
            </div>
          </header>
          <div className={s.usersControls}>
            <nav className={s.filterChips} aria-label="Filter perk grants by state">
              <Link
                className={s.chip}
                href={perksHref(null)}
                prefetch={false}
                aria-current={stateFilter === null ? "page" : undefined}
              >
                All{" "}
                <span>{counts.total.toLocaleString("en-US")}</span>
              </Link>
              {STATE_FILTERS.map((state) => (
                <Link
                  key={state}
                  className={s.chip}
                  href={perksHref(state)}
                  prefetch={false}
                  aria-current={stateFilter === state ? "page" : undefined}
                >
                  {STATE_LABELS[state]}{" "}
                  <span>{counts[state].toLocaleString("en-US")}</span>
                </Link>
              ))}
            </nav>
          </div>
          {visible.length === 0 ? (
            <p className={s.empty}>
              {counts.total === 0
                ? "No perk grants recorded yet. Open an account profile to grant one."
                : `No ${stateFilter ? `${STATE_LABELS[stateFilter].toLowerCase()} ` : ""}perk grants.`}
            </p>
          ) : (
            <OwnerTable label="Granted perks" className={s.perksTable}>
              <caption className="sr-only">Granted perks with account, state and expiry</caption>
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Perk</th>
                  <th scope="col">State</th>
                  <th scope="col">Granted at</th>
                  <th scope="col">Expires at</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((grant) => (
                  <tr key={grant.id}>
                    <th scope="row">
                      <Link
                        href={`/usage-dashboard/users/${encodeAccountRef(grant.userId)}`}
                        prefetch={false}
                      >
                        <bdi>{grant.userName.trim() || "No display name"}</bdi>
                      </Link>
                      <small>
                        <bdi>{grant.userEmail || "—"}</bdi>
                      </small>
                    </th>
                    <td>
                      <span className={s.perkCell}>
                        <b>{grant.label}</b>
                        <span className={s.badge}>{PERK_KIND_LABELS[grant.perkKind]}</span>
                      </span>
                      {grant.resolveAmount != null ? (
                        <small>{grant.resolveAmount.toLocaleString("en-US")} RESOLVE</small>
                      ) : null}
                    </td>
                    <td>
                      <span className={stateClass(grant.state)}>{STATE_LABELS[grant.state]}</span>
                    </td>
                    <td>{formatInstant(grant.grantedAt)}</td>
                    <td>{formatInstant(grant.expiresAt)}</td>
                    <td>{grant.reason ?? "—"}</td>
                    <td>
                      {grant.state === "active" ? (
                        <PerkRevokeButton perkId={grant.id} label={grant.label} />
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </OwnerTable>
          )}
          {pages > 1 && (
            <nav className={s.pagination} aria-label="Perk history pages">
              <span>Page {page} of {pages}</span>
              {page > 1 && (
                <Link href={perksHref(stateFilter, page - 1)} prefetch={false}>Previous</Link>
              )}
              {page < pages && (
                <Link href={perksHref(stateFilter, page + 1)} prefetch={false}>Next</Link>
              )}
            </nav>
          )}
        </section>
      </main>
    </OwnerShell>
  );
}
