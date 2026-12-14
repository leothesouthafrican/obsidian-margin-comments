import { expect, it } from "vitest";
import {
	address,
	candidates,
	deliver,
	authorAgent,
	replyText,
	quoteText,
	fileQuery,
	fileTokens,
	fileChoices,
} from "../../src/mentions";

it("completes files alongside agent handles without interpreting code, headings or quotes", () => {
	expect(fileQuery("@Codex see #vol")).toEqual({ start: 11, query: "vol" });
	expect(fileQuery("[[My File")).toEqual({ start: 0, query: "My File" });
	expect(fileQuery("#")).toEqual({ start: 0, query: "" });
	for (const text of [
		"x#tag",
		"# Heading",
		"#tag @cl",
		"##",
		"url/#part",
		"> #vol",
		"~~~\n#vol",
		"![[",
		"see [[File]]",
		"ask `#vol",
	]) {
		expect(fileQuery(text)).toBeNull();
	}
	const text = "[[A @Claude]] and [[folder/Test|Title]]\n> [[ignore]]\n`[[code]]` ![[embed]]";
	expect(fileTokens(text).map(({ start, end }) => text.slice(start, end))).toEqual([
		"[[A @Claude]]",
		"[[folder/Test|Title]]",
	]);
	expect(address(text)).toBeNull();
	expect(replyText(text, "Codex")).toBe("@Codex " + text);
});

it("finds titles, paths and aliases and disambiguates names without embedding attachments", () => {
	const paths = [
		"A/Storage.md",
		"B/Storage.md",
		"Volume.pdf",
		"Volumes.md",
		"Old/Volume Groups.md",
		".private/Volumes.md",
		"Notes/a#b.md",
	];
	const files = paths.map((path) => ({ path, aliases: path === "Volumes.md" ? ["Disk"] : [] }));
	const find = (query: string) => fileChoices(files, query).map((choice) => choice.insert);
	expect(find("Storage")).toEqual(["[[A/Storage|Storage]]", "[[B/Storage|Storage]]"]);
	expect(find("DISK")).toEqual(["[[Volumes]]"]);
	expect(find("old/")).toEqual(["[[Volume Groups]]"]);
	expect(find("pdf")).toEqual(["[[Volume.pdf]]"]);
	expect(find("Volume")[0]).toBe("[[Volumes]]");
	expect(find("")).toHaveLength(5);
	expect(find("missing")).toEqual([]);
	expect(
		fileChoices(
			[
				{ path: "Root.md", aliases: [] },
				{ path: "Folder/Root.md", aliases: [] },
			],
			"root",
		).map((c) => c.insert),
	).toContain("[[Root.md|Root]]");
});

it("matches handles in prose and distinguishes full-note requests", () => {
	expect(address(" @codex: explain this")).toEqual({ agent: "Codex", review: false });
	expect(address("@Claude REVIEW: focus on examples")).toEqual({ agent: "Claude", review: true });
	expect(address("@codex review")).toEqual({ agent: "Codex", review: true });
	expect(address("@codex review this sentence")?.review).toBe(false);
	for (const text of [
		"email@codex",
		"> ask @Claude",
		"~~~\n@Claude\n~~~",
		"ask `@Claude question`",
		"[ask @Claude](https://example.org)",
		"@claudette",
		"\u0060@codex\u0060",
		"@Codex.com",
	])
		expect(address(text)).toBeNull();
});
it("completes only the current handle", () => {
	expect(candidates("@")).toEqual(["Codex", "Claude"]);
	expect(candidates("@cL")).toEqual(["Claude"]);
	expect(candidates("hello @")).toEqual(["Codex", "Claude"]);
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

it("addresses edits, replies and quotes without mixing recipients", () => {
	expect(address("Look at vault and answer in context\n@claude")?.agent).toBe("Claude");
	expect(address("Explain @codex please")?.agent).toBe("Codex");
	expect(address("Review: examples @claude")?.review).toBe(true);
	expect(authorAgent("Opus 5.5 · Claude Code")).toBe("Claude");
	expect(authorAgent("GPT-6.3 · Codex")).toBe("Codex");
	expect(authorAgent("Claude Smith")).toBeNull();
	expect(replyText("Question", "Claude")).toBe("@Claude Question");
	expect(replyText("Question @Codex", "Claude")).toBe("Question @Codex");
	expect(replyText("Question", null)).toBe("Question");
	expect(replyText("@{Alex} Question", "Claude")).toBe("@{Alex} Question");
	expect(quoteText("first\n@Claude example")).toBe("> first\n> @Claude example");
	expect(address(quoteText("first\n@Claude example"))).toBeNull();
});
