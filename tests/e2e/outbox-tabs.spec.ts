import { expect, test } from "@playwright/test";

const sent = (page: import("@playwright/test").Page): Promise<string[]> =>
  page.evaluate(() => JSON.parse(localStorage.getItem("sent") ?? "[]") as string[]);

test("EC-CHT-21 two tabs share one outbox: a message queued in the follower is delivered once, by the leader, and shown in both", async ({
  context,
}) => {
  const first = await context.newPage();
  await first.goto("/outbox.html?offline");
  await first.evaluate(() => localStorage.removeItem("sent"));
  const second = await context.newPage();
  await second.goto("/outbox.html?offline");
  await expect(first.locator("h1")).toBeVisible();
  // Queue from the second tab (the follower) and from the first (the leader); the host is still unreachable.
  await second.evaluate(() => window.__tab?.enqueue("from-second"));
  await first.evaluate(() => window.__tab?.enqueue("from-first"));
  await expect(first.locator("#queue li")).toHaveCount(2);
  await expect(second.locator("#queue li")).toHaveCount(2); // both tabs show the same queue
  expect(await first.evaluate(() => window.__tab?.ids())).toEqual(["from-second", "from-first"]);
  // The host becomes reachable: exactly the leader delivers, once per message, in order.
  await first.evaluate(() => window.__tab?.allow());
  await second.evaluate(() => window.__tab?.allow()); // a follower's flush must not deliver anything itself
  await expect.poll(() => sent(first)).toEqual(["from-second", "from-first"]);
  await expect(first.locator("#queue li")).toHaveCount(0);
  await expect(second.locator("#queue li")).toHaveCount(0);
});

test("EC-CHT-21 when the leader tab closes, the other tab takes over and delivers the queue", async ({
  context,
}) => {
  const leader = await context.newPage();
  await leader.goto("/outbox.html?offline");
  await leader.evaluate(() => localStorage.removeItem("sent"));
  const other = await context.newPage();
  await other.goto("/outbox.html?offline");
  await leader.evaluate(() => window.__tab?.enqueue("survivor"));
  await expect(other.locator("#queue li")).toHaveCount(1);
  await leader.close(); // the leader is gone with a message still queued
  await other.evaluate(() => window.__tab?.allow());
  await expect.poll(() => sent(other), { timeout: 10_000 }).toEqual(["survivor"]);
});
