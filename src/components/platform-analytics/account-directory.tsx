import Link from "next/link";
import type { RegisteredUsers } from "@/server/dal/registered-users";
import { utcDay, type UsageWindow } from "@/domain/platform-analytics";
import s from "./platform-usage.module.css";

const signupDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

export function AccountDirectory({
  directory,
  window,
}: {
  directory: RegisteredUsers;
  window: UsageWindow;
}) {
  const pageHref = (page: number) =>
    `/usage-dashboard/insights?range=${window.days}&through=${utcDay(window.lastDay)}&usersPage=${page}#users`;

  return (
    <section id="users" aria-labelledby="registered-users-title" className={s.card} tabIndex={-1}>
      <header className={s.cardHead}>
        <div>
          <span className={s.label}>Account directory</span>
          <h2 id="registered-users-title">Registered users</h2>
          <p>
            All current accounts, newest sign-ups first. Usage consent and reporting dates don’t
            filter this list.
          </p>
        </div>
        {directory.state === "ready" && (
          <span className={s.accountCount}>
            {directory.total.toLocaleString("en-US")} {directory.total === 1 ? "account" : "accounts"}
          </span>
        )}
      </header>
      {directory.state === "unavailable" ? (
        <p className={s.empty}>The account directory is unavailable. Refresh to try again.</p>
      ) : directory.total === 0 ? (
        <p className={s.empty}>No registered accounts yet.</p>
      ) : directory.accounts.length === 0 ? (
        <p className={s.empty}>
          There are no accounts on this page.{" "}
          <Link className="underline" prefetch={false} href={pageHref(1)}>Back to newest sign-ups</Link>
        </p>
      ) : (
        <>
          <table className={s.directoryTable}>
            <caption className="sr-only">Registered users by sign-up date, newest first</caption>
            <thead>
              <tr>
                <th scope="col">Display name</th>
                <th scope="col">Signed up (UTC)</th>
              </tr>
            </thead>
            <tbody>
              {directory.accounts.map(({ name, signedUpOn, ref }, index) => (
                <tr key={index}>
                  <th scope="row">
                    <Link prefetch={false} href={`/usage-dashboard/users/${ref}`}>
                      <bdi>{name.trim() || "No display name"}</bdi>
                    </Link>
                  </th>
                  <td>
                    <time dateTime={signedUpOn}>{signupDate.format(new Date(signedUpOn))}</time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {directory.pages > 1 && (
            <nav className={s.directoryPages} aria-label="Registered user pages">
              <span>
                Page {directory.page.toLocaleString("en-US")} of {directory.pages.toLocaleString("en-US")}
              </span>
              {directory.page > 1 && (
                <Link prefetch={false} href={pageHref(directory.page - 1)}>Newer sign-ups</Link>
              )}
              {directory.page < directory.pages && (
                <Link prefetch={false} href={pageHref(directory.page + 1)}>Older sign-ups</Link>
              )}
            </nav>
          )}
        </>
      )}
    </section>
  );
}
