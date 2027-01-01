import Link from "next/link";
import { Crown, Trophy, Users, Zap } from "lucide-react";
import {
  OWNER_USERS_FILTERS,
  OWNER_USERS_FILTER_LABELS,
  OWNER_USERS_SORTS,
  OWNER_USERS_SORT_LABELS,
  type OwnerUsersResult,
} from "@/server/platform-usage/owner-users";
import s from "./platform-usage.module.css";
import { OwnerSearch } from "./owner-search";

const number = (value: number) => value.toLocaleString("en-US");

const summaries = [
  { key: "all", label: "Total Users", Icon: Users },
  { key: "active", label: "Active (30d)", Icon: Zap },
  { key: "high_streak", label: "High Streak", Icon: Trophy },
  { key: "premium", label: "Premium", Icon: Crown },
] as const;

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function consistencyLabel(value: number | null): string {
  if (value === null) return "—";
  return `${(value * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

function usersHref(params: {
  filter?: string;
  sort?: string;
  q?: string;
  page?: number;
}): string {
  const search = new URLSearchParams();
  if (params.filter && params.filter !== "all") search.set("filter", params.filter);
  if (params.sort && params.sort !== "newest") search.set("sort", params.sort);
  if (params.q) search.set("q", params.q);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  const query = search.toString();
  return query ? `/usage-dashboard/users?${query}` : "/usage-dashboard/users";
}

export function OwnerUsersTable({ result }: { result: OwnerUsersResult }) {
  const hasMatches = result.total > 0;
  const { page, pages, pageSize, counts } = result;
  const offset = (page - 1) * pageSize;
  const links = [...new Set([1, page - 1, page, page + 1, pages])]
    .filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const hrefFor = (overrides: {
    filter?: string;
    sort?: string;
    q?: string;
    page?: number;
  }) =>
    usersHref({
      filter: result.filter,
      sort: result.sort,
      q: result.q,
      ...overrides,
    });

  return (
    <main className={s.consoleContent}>
      <OwnerSearch q={result.q} filter={result.filter} sort={result.sort} clearHref={hrefFor({ q: "" })} />
      <div className={s.intro}>
        <div>
          <h1>Users</h1>
          <p>Find and manage your ETHOS community.</p>
        </div>
        {result.q && <p>Counts for “<bdi>{result.q}</bdi>” · {number(result.allCount)} registered overall</p>}
      </div>
      <section className={s.summaryGrid} aria-label="User counts">
        {summaries.map(({ key, label, Icon }) => (
          <article key={key} className={s.card} data-metric={key}>
            <Icon size={24} aria-hidden />
            <div><strong>{number(counts[key])}</strong>{label}</div>
          </article>
        ))}
      </section>
      <section aria-label="Account directory">
        <div className={s.usersControls}>
          <nav id="user-filters" tabIndex={-1} className={s.filterChips} aria-label="Filter accounts">
            {OWNER_USERS_FILTERS.map((filter) => (
              <Link
                key={filter}
                href={hrefFor({ filter })}
                prefetch={false}
                aria-current={result.filter === filter ? "page" : undefined}
                className={s.chip}
              >
                {filter === "new" ? "New Users" : OWNER_USERS_FILTER_LABELS[filter]}{" "}
                <span>{number(result.counts[filter])}</span>
              </Link>
            ))}
          </nav>
          <form action="/usage-dashboard/users" method="get" className={s.usersControlsForm}>
            {result.filter !== "all" ? (
              <input type="hidden" name="filter" value={result.filter} />
            ) : null}
            {result.q ? <input type="hidden" name="q" value={result.q} /> : null}
            <label htmlFor="owner-users-sort">Sort</label>
            <select key={result.sort} id="owner-users-sort" name="sort" defaultValue={result.sort}>
              {OWNER_USERS_SORTS.map((sort) => (
                <option key={sort} value={sort}>
                  {OWNER_USERS_SORT_LABELS[sort]}
                </option>
              ))}
            </select>
            <button type="submit">Apply</button>
          </form>
        </div>

        {result.allCount === 0 ? (
          <p className={s.empty}>No accounts yet.</p>
        ) : !hasMatches ? (
          <p className={s.empty}>
            No accounts match these filters.{" "}
            <Link href="/usage-dashboard/users" prefetch={false}>
              Reset filters
            </Link>
          </p>
        ) : (
          <div role="region" aria-label="Registered accounts" tabIndex={0}>
            <ul className={s.userList}>
              {result.users.map((row) => {
                const href = `/usage-dashboard/users/${row.ref}`;
                const perks = [...new Set(row.activePerks.map((perk) => perk.label))];
                return (
                  <li key={row.ref} className={s.userRow}>
                    <div className={s.rowIdentity}>
                      <span className={s.avatar} aria-hidden>
                        {row.image ? (
                          // eslint-disable-next-line @next/next/no-img-element -- account avatar URL
                          <img src={row.image} alt="" referrerPolicy="no-referrer" width={44} height={44} />
                        ) : initialsFor(row.name)}
                      </span>
                      <div>
                        <Link href={href} prefetch={false}><bdi>{row.name.trim() || "No display name"}</bdi></Link>
                        <small><bdi>{row.email}</bdi></small>
                      </div>
                    </div>
                    <div className={s.rowStats}>
                      <span><strong>{number(row.streak)}d</strong>Streak</span>
                      <span><strong>{consistencyLabel(row.consistency30d)}</strong>Consistency<span className="sr-only"> (30d)</span></span>
                      <span><strong>{number(row.habitsActive)}/{number(row.habitsTotal)}</strong>Habits<span className="sr-only"> (active/total)</span></span>
                    </div>
                    <div className={s.perkTags}>
                      {perks.length ? perks.map((label) => <span key={label}>{label}</span>) :
                        row.hasPremium ? <span>Premium</span> : <small>Registered</small>}
                    </div>
                    <span className={`${s.badge} ${s.userStatus}`} data-state={row.status}>{row.status}</span>
                    <Link className={s.viewLink} aria-label={`View ${row.name.trim() || "account"}`} href={href} prefetch={false}>View</Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <nav className={s.userPages} aria-label="Account pages">
          <span>Showing {number(hasMatches ? offset + 1 : 0)}–{number(offset + result.users.length)} of {number(result.total)} users</span>
          {result.page > 1 ? (
            <Link href={hrefFor({ page: result.page - 1 })} prefetch={false}>
              Previous
            </Link>
          ) : null}
          {links.map((n, index) => (
            <span key={n}>
              {index > 0 && n - links[index - 1]! > 1 && <span aria-hidden>…</span>}
              <Link href={hrefFor({ page: n })} aria-label={`Page ${n}`} aria-current={page === n ? "page" : undefined} prefetch={false}>{n}</Link>
            </span>
          ))}
          {result.page < result.pages ? (
            <Link href={hrefFor({ page: result.page + 1 })} prefetch={false}>
              Next
            </Link>
          ) : null}
        </nav>
      </section>
    </main>
  );
}
