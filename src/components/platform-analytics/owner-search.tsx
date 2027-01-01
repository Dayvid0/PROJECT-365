import Link from "next/link";
import { ScrollText, Search, SlidersHorizontal } from "lucide-react";
import s from "./platform-usage.module.css";

export function OwnerSearch({ q = "", filter, sort, clearHref }: {
  q?: string;
  filter?: string;
  sort?: string;
  clearHref?: string;
}) {
  return (
    <div className={s.searchRow}>
      <form action="/usage-dashboard/users" method="get" role="search" className={s.usersSearchForm}>
        {filter && filter !== "all" && <input type="hidden" name="filter" value={filter} />}
        {sort && sort !== "newest" && <input type="hidden" name="sort" value={sort} />}
        <button type="submit" aria-label="Search"><Search size={20} /></button>
        <input key={q} name="q" type="search" aria-label="Search" defaultValue={q} maxLength={100}
          placeholder="Name, email or streak" />
        {q && clearHref && <Link href={clearHref} prefetch={false}>Clear</Link>}
      </form>
      {filter ? (
        <a href="#user-filters" aria-label="Jump to account filters" title="Account filters"><SlidersHorizontal size={20} /></a>
      ) : (
        <Link href="/usage-dashboard/administration#audit-log" prefetch={false} aria-label="Review audit log" title="Review audit log"><ScrollText size={21} /></Link>
      )}
    </div>
  );
}
