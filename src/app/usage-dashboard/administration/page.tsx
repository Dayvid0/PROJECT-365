import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { OwnerShell } from "@/components/platform-analytics/owner-shell";
import { OwnerTable } from "@/components/platform-analytics/owner-table";
import { ownerAuditLabel, perkDefinition, PERK_ENFORCEMENT_NOTE } from "@/domain/perks";
import { ForbiddenError, UnauthorizedError } from "@/server/dal/errors";
import { requirePlatformOwner } from "@/server/dal/auth-guard";
import {
  listOwnerAudit,
  OWNER_AUDIT_PAGE_SIZE,
  type OwnerAuditEntry,
} from "@/server/dal/owner-audit";
import { encodeAccountRef } from "@/server/platform-usage/account-ref";
import s from "@/components/platform-analytics/platform-usage.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Owner · Administration",
  robots: { index: false, follow: false, nocache: true },
};

const auditTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

function metadataSummary(metadata: OwnerAuditEntry["metadata"]): string {
  if (!metadata) return "—";
  const parts: string[] = [];
  if (typeof metadata.perkKey === "string") {
    const definition = perkDefinition(metadata.perkKey);
    if (definition) parts.push(definition.label);
  }
  if (typeof metadata.resolveAmount === "number") {
    parts.push(`${metadata.resolveAmount.toLocaleString("en-US")} RESOLVE`);
  }
  if (typeof metadata.durationDays === "number") {
    parts.push(`${metadata.durationDays} days`);
  }
  if (typeof metadata.reason === "string" && metadata.reason.trim()) {
    parts.push(`Reason: ${metadata.reason.trim()}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "—";
}

function parsePage(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

export default async function OwnerAdministrationPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { page: pageParam } = await searchParams;
  const page = parsePage(pageParam);
  const offset = (page - 1) * OWNER_AUDIT_PAGE_SIZE;
  const { entries, ownerName } = await (async () => {
    const { user } = await requirePlatformOwner();
    const entries = await listOwnerAudit({ limit: OWNER_AUDIT_PAGE_SIZE, offset });
    return { entries, ownerName: user.name };
  })().catch((error: unknown) => {
    if (error instanceof UnauthorizedError) {
      redirect("/login?callbackURL=%2Fusage-dashboard%2Fadministration");
    }
    if (error instanceof ForbiddenError) notFound();
    throw error;
  });

  return (
    <OwnerShell active="administration" ownerName={ownerName}>
      <main className={s.consoleContent}>
        <div className={s.intro}>
          <div>
            <h1>Administration</h1>
            <p>Owner gate rules and the append-only audit log of account views and perk changes.</p>
          </div>
        </div>

        <section className={s.card} aria-labelledby="owner-gate-title">
          <header className={s.cardHead}>
            <div>
              <span className={s.label}>Access control</span>
              <h2 id="owner-gate-title">How the owner gate works</h2>
            </div>
          </header>
          <ul className={s.auditNotes}>
            <li>
              Owner pages and owner API entry points use <code>requirePlatformOwner</code> to restrict
              access to the account configured in <code>DAYMARK_OWNER_ID</code>.
            </li>
            <li>
              Each successful account profile read and perk change is recorded in <code>owner_audit_log</code>{" "}
              with actor, target and metadata.
            </li>
            <li>{PERK_ENFORCEMENT_NOTE}</li>
          </ul>
        </section>

        <section id="audit-log" className={s.card} aria-labelledby="audit-log-title">
          <header className={s.cardHead}>
            <div>
              <span className={s.label}>Audit log</span>
              <h2 id="audit-log-title">Owner activity</h2>
              <p>Newest first, times in UTC.</p>
            </div>
          </header>
          {entries.length === 0 ? (
            <p className={s.empty}>
              {page > 1 ? "No audit entries on this page." : "No audit entries recorded yet."}
            </p>
          ) : (
            <OwnerTable label="Audit log" className={s.auditTable}>
              <caption className="sr-only">Owner console audit log entries</caption>
              <thead>
                <tr>
                  <th scope="col">Time (UTC)</th>
                  <th scope="col">Action</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Target</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <time dateTime={entry.createdAt}>
                        {auditTime.format(new Date(entry.createdAt))}
                      </time>
                    </td>
                    <th scope="row">{ownerAuditLabel(entry.action)}</th>
                    <td>
                      <span>{entry.actorName ?? "Unknown account"}</span>
                      {entry.actorEmail ? <small>{entry.actorEmail}</small> : null}
                    </td>
                    <td>
                      {entry.targetUserId ? (
                        <Link
                          href={`/usage-dashboard/users/${encodeAccountRef(entry.targetUserId)}`}
                          prefetch={false}
                        >
                          {entry.targetName ?? "Unknown account"}
                        </Link>
                      ) : (
                        <span>{entry.targetName ?? "—"}</span>
                      )}
                      {entry.targetEmail ? <small>{entry.targetEmail}</small> : null}
                    </td>
                    <td>{metadataSummary(entry.metadata)}</td>
                  </tr>
                ))}
              </tbody>
            </OwnerTable>
          )}
          <nav className={s.pagination} aria-label="Audit log pages">
            <span>Page {page.toLocaleString("en-US")}</span>
            {page > 1 ? (
              <Link
                href={`/usage-dashboard/administration?page=${page - 1}`}
                prefetch={false}
              >
                Previous
              </Link>
            ) : null}
            {entries.length === OWNER_AUDIT_PAGE_SIZE ? (
              <Link
                href={`/usage-dashboard/administration?page=${page + 1}`}
                prefetch={false}
              >
                Next
              </Link>
            ) : null}
          </nav>
        </section>
      </main>
    </OwnerShell>
  );
}
