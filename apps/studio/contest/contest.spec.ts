// A player seals, backs up, reveals and reaches the leaderboard, with a stand-in wallet that signs here in Node.
import { expect, test } from "@playwright/test";
import { claimCredits, commitEntry, createChallenge, encodeProof, entryAddress, getChallenge, getStructures, newSecret, raiseStructure, seal, structureAddress } from "@strussa/client";
import { clock, fund, localNetwork, run, until } from "@strussa/client/local";
import { canonicalize, findBuildOrder, solve, type Link, type Point } from "@strussa/core";
import { generateKeyPairSigner, getTransactionDecoder, signTransaction } from "@solana/kit";
import { wire } from "@strussa/client";
import { RIVER } from "../src/levels.ts";

let net: Awaited<ReturnType<typeof localNetwork>>;
test.beforeAll(async () => { net = await localNetwork(); });
test.afterAll(async () => { await net?.stop(); });

const bridge = (height: number) => {
  const c = canonicalize([...RIVER.start.points, [50, height]] as Point[], [...RIVER.start.links, [0, 3], [2, 3], [1, 3]] as Link[]);
  return encodeProof(c.points, c.links, solve(RIVER.challenge, c.points, c.links)!, findBuildOrder(c.points, c.links)!);
};
async function round(id: number, sealing: number, statics = RIVER.challenge) {
  const now = await clock(net.rpc), rules = { name: `Round ${id}`, statics, commitUntil: now + sealing, revealUntil: now + 7200, creditsPerPlayer: 2 };
  await run(net.rpc, net.admin, [await createChallenge(net.admin.address, id, rules)]);
  return (await getChallenge(net.rpc, net.admin.address, id))!;
}

test("seal, back up, reveal, and appear on the leaderboard", async ({ page }) => {
  const { rpc } = net, rival = await generateKeyPairSigner(), player = await generateKeyPairSigner();
  await fund(rpc, rival);

  // An earlier round, where a rival raised a design to build on.
  const first = await round(1, 8), proof = bridge(30), secret = newSecret();
  await run(rpc, rival, [await claimCredits(rival.address, first.address), await commitEntry(rival.address, first.address, 0, await seal(rival.address, first.address, proof, secret))]);
  await until(rpc, first.commitUntil);
  await run(rpc, rival, [await raiseStructure(rival.address, first.address, 0, proof, secret)]);
  const second = await round(2, 35);
  // Newer, but with a heavier load than the level on screen. The studio must not offer it.
  await round(3, 3600, { ...RIVER.challenge, loads: [[50, 0, 0, -20_000]] });

  // A stranger's challenge with the same rules. It is real, but it is not an official round.
  const end = await clock(rpc) + 3600;
  await run(rpc, rival, [await createChallenge(rival.address, 1, { name: "River bridge", statics: RIVER.challenge, commitUntil: end, revealUntil: end + 60, creditsPerPlayer: 9 })]);

  let refuse = true;
  await page.exposeFunction("signInNode", async (bytes: number[]) => {
    if (refuse) { refuse = false; throw new Error("User rejected the request."); }
    return [...wire(await signTransaction([player.keyPair], getTransactionDecoder().decode(Uint8Array.from(bytes)) as never))];
  });
  await page.addInitScript(({ address }) => {
    const account = { address, publicKey: new Uint8Array(32), chains: ["solana:devnet"], features: ["solana:signTransaction"] };
    const wallet = {
      version: "1.0.0", name: "Test Wallet", icon: "data:image/png;base64,", chains: ["solana:devnet"], accounts: [account],
      features: {
        "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
        "solana:signTransaction": { version: "1.0.0", supportedTransactionVersions: ["legacy", 0], signTransaction: async ({ transaction, chain }: { transaction: Uint8Array; chain: string }) => {
          if (chain !== "solana:devnet") throw new Error("wrong network");
          const sign = (window as unknown as { signInNode(b: number[]): Promise<number[]> }).signInNode;
          return [{ signedTransaction: Uint8Array.from(await sign([...transaction])) }];
        } },
      },
    };
    const register = ({ register }: { register(w: unknown): void }) => register(wallet);
    window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }));
    window.addEventListener("wallet-standard:app-ready", (e) => register((e as CustomEvent).detail));
  }, { address: player.address });
  page.on("pageerror", (e) => { throw e; });

  const loaded: string[] = [];
  page.on("request", (r) => loaded.push(r.url()));
  await page.goto("/play/#c=river");
  await expect(page.locator("#length")).toHaveText("10.000 m");
  expect(loaded.filter((u) => /contest|8999/.test(u)), "playing loads no wallet code and calls no network").toEqual([]);

  // Without a wallet, the last round can be read and its designs opened.
  const note = page.locator("#contest-note"), board = page.locator("#contest-board li");
  await page.click("#contest");
  await expect(page.locator("#contest-board-title")).toHaveText("Last round");
  await expect(board).toHaveCount(1);
  await expect(board).toContainText("24.660 m");
  await expect(page.locator("#contest-phase")).toContainText("Seal your design by");
  await board.getByRole("button", { name: "Open" }).click();
  await expect(page.locator("#length")).toHaveText("24.660 m");

  // Improve it: lower the top joint.
  await page.click("[data-tool=move]");
  const stage = page.locator("#stage"), box = (await stage.boundingBox())!, [scale, ox, oy] = (await stage.getAttribute("data-view"))!.split(",").map(Number);
  await page.touchscreen.tap(box.x + ox + 50 * scale, box.y + oy - 30 * scale);
  for (let i = 0; i < 5; i++) await page.click("[aria-label='Move joint down']");
  const length = (await page.locator("#length").textContent())!;

  await page.click("#contest");
  await page.getByRole("button", { name: "Connect Test Wallet" }).click();
  await expect(page.locator("#contest-left")).toHaveText("2 of 2 free entries left.");
  await page.click("#contest-seal");
  await expect(note).toHaveText("You cancelled that in your wallet. Nothing was sent.");
  await expect(page.locator("#contest-mine li")).toHaveCount(0);
  await page.click("#contest-seal");
  await expect(note).toContainText("needs free test SOL");
  await fund(rpc, player);
  await page.click("#contest-seal");
  await expect(note).toContainText("Sealed.");
  await expect(page.locator("#contest-left")).toHaveText("1 of 2 free entries left.");
  await expect(page.locator("#contest-mine li")).toHaveText([`Entry 1: ${length}Sealed`]);

  // Lose the browser's copy, then bring it back from the backup file.
  const [file] = await Promise.all([page.waitForEvent("download"), page.click("#contest-backup")]), saved = await file.path();
  await page.evaluate(() => localStorage.clear());
  await page.reload();                                              // now a first visit, so it opens on the footbridge
  await page.click("#challenges");
  await page.click("[data-level=river]");
  await until(rpc, second.commitUntil + 1);
  await page.click("#contest");
  await page.getByRole("button", { name: "Connect Test Wallet" }).click();
  await expect(page.locator("#contest-phase")).toContainText("Sealing is over");
  await expect(page.locator("#contest-mine li")).toHaveCount(0);
  await page.setInputFiles("#contest-restore", saved);
  await expect(note).toHaveText("Restored 3 entries.");
  await page.getByRole("button", { name: "Reveal" }).click();

  await expect(note).toHaveText("Your bridge is raised, and it is on the leaderboard.");
  await expect(page.locator("#contest-board-title")).toHaveText("Leaderboard");
  await expect(board).toHaveText([`${length} by youImproves on an earlier designOpen`]);
  await expect(page.locator("#contest-mine li")).toHaveText([`Entry 1: ${length}Raised`]);
  const [mine] = await getStructures(rpc, second.address), [theirs] = await getStructures(rpc, first.address);
  expect([mine.player, mine.parent, mine.address]).toEqual([player.address, theirs.designId, await structureAddress(await entryAddress(second.address, player.address, 0))]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/contest.png" });
});
