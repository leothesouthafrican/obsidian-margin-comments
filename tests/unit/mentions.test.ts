import { expect, it } from "vitest";
import { address, candidates, deliver } from "../../src/mentions";

it("matches only explicit leading handles and distinguishes full-note requests", () => {
	expect(address(" @codex: explain this")).toEqual({ agent: "Codex", review: false });
	expect(address("@Claude REVIEW: focus on examples")).toEqual({ agent: "Claude", review: true });
	expect(address("@codex review")).toEqual({ agent: "Codex", review: true });
	expect(address("@codex review this sentence")?.review).toBe(false);
	for (const text of [
		"email@codex",
		"ask @Claude",
		"@claudette",
		"\u0060@codex\u0060",
		"@Codex.com",
	])
		expect(address(text)).toBeNull();
});
it("completes only a handle at the beginning", () => {
	expect(candidates("@")).toEqual(["Codex", "Claude"]);
	expect(candidates("@cL")).toEqual(["Claude"]);
	expect(candidates("hello @")).toEqual([]);
	expect(candidates("@Codex ")).toEqual([]);
});
it("dispatches once even with two listeners, without transmitting the comment", async () => {
	let count = 0;
	const result = await deliver(
		{ agent: "Codex", review: false },
		"note-key",
		"comment-id",
		(event) => {
			expect(Object.keys(event).sort()).toEqual([
				"agent",
				"commentId",
				"handle",
				"noteKey",
				"review",
			]);
			event.handle(() => {
				count++;
				return Promise.resolve("posted");
			});
			event.handle(() => {
				count++;
				return Promise.resolve("failed");
			});
		},
	);
	expect(result).toBe("posted");
	expect(count).toBe(1);
});
it("reports missing, throwing and rejected adapters", async () => {
	const send = (emit: Parameters<typeof deliver>[3]) =>
		deliver({ agent: "Claude", review: true }, "key", "id", emit);
	expect(await send(() => {})).toBe("offline");
	expect(
		await send(() => {
			throw Error("broken");
		}),
	).toBe("failed");
	expect(await send((e) => e.handle(() => Promise.reject(Error("broken"))))).toBe("failed");
});
