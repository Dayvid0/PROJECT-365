import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { GrantPerkButton } from "../grant-perk-dialog";

it("renders the first grant trigger in a server-rendered profile without mounting the modal", () => {
  const html = renderToStaticMarkup(<GrantPerkButton accountRef="acct_opaque" />);
  expect(html).toContain("Grant Perk");
  expect(html).not.toContain("acct_opaque");
  expect(html).not.toContain("Reason for Granting (Optional)");
  expect(html).not.toContain("Select Reward Type");
});
