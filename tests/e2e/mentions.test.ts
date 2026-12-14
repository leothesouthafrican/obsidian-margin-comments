import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
	launchObsidian,
	waitForWorkspace,
	enablePlugin,
	createTempVault,
	dismissModals,
} from "./launch.mjs";

/* eslint-disable @typescript-eslint/no-explicit-any */

const NOTE = "alpha/note.md";
const BODY = ["first line of the note", "second line of the note", "third line of the note"].join(
	"\n",
);

describe("agent mentions", () => {
	let vault: { path: string; remove(): void };
	let session: { page: any; close(): Promise<void> };
	let page: any;

	beforeAll(async () => {
		vault = createTempVault({
			[NOTE]: BODY,
			"Study/Volumes.md": "---\naliases: [Storage unit]\n---\nVolumes",
			"Archive/Pods.md": "Older",
			"Study/Pods.md": "Active",
			"Archive/sample.pdf": "Synthetic attachment",
		});
		session = await launchObsidian(vault.path);
		page = session.page;
		page.setDefaultTimeout(5000);
		await waitForWorkspace(page);
		await enablePlugin(page, "margin-comments");
		await page.evaluate(async (note: string) => {
			const file = window.app.vault.getAbstractFileByPath(note);
			await window.app.workspace.getLeaf(false).openFile(file, { state: { mode: "source" } });
		}, NOTE);
		await page.waitForSelector(".workspace-leaf.mod-active .cm-editor", { timeout: 30000 });
		await dismissModals(page);

		await page.evaluate((note: string) => {
			const w = window as any;
			const plugin = w.app.plugins.plugins["margin-comments"];
			w.sent = [];
			w.alerts = [];
			Object.defineProperty(document, "hasFocus", { configurable: true, value: () => false });
			w.Notification = class {
				static permission = "granted";
				constructor(title: string, options: { body?: string }) {
					w.alerts.push([title, options.body]);
				}
				close() {}
			};
			w.app.workspace.on("margin-comments:mention", (event: any) => {
				event.handle(async () => {
					const comments = await plugin.storage.getCommentsForFile(note);
					const saved = comments.find((c: any) => c.id === event.commentId);
					if (!saved) throw Error("Not saved");
					w.sent.push([event.agent, event.review, saved.content]);
					await plugin.storage.saveComment({
						...saved,
						parentId: saved.parentId ?? saved.id,
						id: crypto.randomUUID(),
						author: event.agent,
						content: "Synthetic answer",
					});
					return "posted";
				});
			});
		}, NOTE);
	}, 180000);
	afterAll(async () => {
		await session?.close();
		vault?.remove();
	});
	it("saves mentions before dispatch, opens replies and follows the selected file", async () => {
		const gutters = await page.locator(".cm-gutters").boundingBox();
		const line = await page.locator(".cm-line").nth(1).boundingBox();
		await page.mouse.move(gutters.x + gutters.width / 2, line.y + line.height / 2);
		await page.waitForSelector(".inline-comment-marker", { timeout: 5000 });
		await page.mouse.click(gutters.x + gutters.width / 2, line.y + line.height / 2);
		await page.waitForSelector(".inline-comment-composer", { timeout: 5000 });

		const field = page.locator(".inline-comment-composer-input");
		await field.fill("@");
		expect(await page.locator(".inline-comment-agent-option").allTextContents()).toEqual([
			"@Codex",
			"@Claude",
		]);
		await field.evaluate((el: HTMLTextAreaElement) => {
			el.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
			);
		});
		expect(await field.inputValue()).toBe("@Codex ");
		await field.fill("@Codex Explain #storage un");
		await field.locator("..").locator('[title="Study/Volumes.md"]').click();
		expect(await field.inputValue()).toBe("@Codex Explain [[Volumes]] ");
		expect(await page.locator(".inline-comment-file-ink").innerText()).toBe("[[Volumes]]");
		expect(await page.locator(".inline-comment-agents").innerText()).toContain("1 linked note");
		expect(await page.locator(".inline-comment-agents").innerText()).toContain(
			"Note, thread and vault lookup",
		);
		await page.locator(".inline-comment-composer .mod-cta").click();
		await page.locator(".notice button", { hasText: "View reply" }).click({ timeout: 8000 });
		await page.waitForSelector(".inline-comment-card.is-selected", { timeout: 5000 });
		const card = page.locator(".inline-comment-card").first();
		await card
			.locator(".inline-comment-body .inline-comment-mention")
			.waitFor({ timeout: 5000 });
		expect(await card.locator(".inline-comment-body .inline-comment-mention").innerText()).toBe(
			"@Codex",
		);
		expect(await card.innerText()).toContain("Synthetic answer");
		expect(await page.evaluate(() => (window as any).alerts)).toEqual([
			["Codex replied", "Open the comment in Obsidian."],
		]);
		const input = card.locator(".inline-comment-replybox-input");
		await card.hover();
		await input.click({ timeout: 5000 });
		await input.fill("@cl");
		await card.locator(".inline-comment-agent-option").click();
		expect(await input.inputValue()).toBe("@Claude ");
		await input.fill("@Claude review: focus");
		expect(await card.locator(".inline-comment-agents").innerText()).toContain(
			"Review · note, thread",
		);
		await card.locator(".inline-comment-send").click();
		await page.waitForFunction(() => (window as any).sent.length === 2);
		await page.waitForFunction(
			() => document.querySelectorAll(".inline-comment-body").length === 4,
		);
		const recipients = async () => page.evaluate(() => (window as any).sent);
		expect(await recipients()).toEqual([
			["Codex", false, "@Codex Explain [[Volumes]]"],
			["Claude", true, "@Claude review: focus"],
		]);
		await card.hover();
		await input.fill("Why?");
		expect(
			await card.locator(".inline-comment-agents .inline-comment-mention").innerText(),
		).toBe("@Claude");
		await card.locator(".inline-comment-send").click();
		await page.waitForFunction(
			() => document.querySelectorAll(".inline-comment-body").length === 6,
		);
		expect((await recipients())[2]).toEqual(["Claude", false, "@Claude Why?"]);
		await card.locator('[aria-label="Quote Codex"]').first().click();
		expect(await input.inputValue()).toBe("> Synthetic answer\n\n");
		await input.fill("> Synthetic answer\n\nExplain this.");
		await card.locator(".inline-comment-send").click();
		await page.waitForFunction(
			() => document.querySelectorAll(".inline-comment-body").length === 8,
		);
		expect((await recipients())[3]).toEqual([
			"Codex",
			false,
			"@Codex\n\n> Synthetic answer\n\nExplain this.",
		]);
		await card.locator('[aria-label="Reply to Claude"]').first().click();
		expect(
			await card.locator(".inline-comment-agents .inline-comment-mention").innerText(),
		).toBe("@Claude");
		await card.locator('[aria-label="Reply without notifying an agent"]').click();
		expect(await input.getAttribute("data-recipient")).toBe("");
		await input.fill("Look at vault and answer in context");
		expect(await input.getAttribute("data-recipient")).toBe("");
		await card.locator(".inline-comment-send").click();
		await page.waitForFunction(
			() => document.querySelectorAll(".inline-comment-body").length === 9,
		);
		expect((await recipients()).length).toBe(4);
		await card.locator('[aria-label="Edit reply"]').last().click();
		const editor = card.locator(".inline-comment-editor-input");
		await editor.fill("Look at vault and answer in context\n@cl");
		await card.locator(".inline-comment-editor .inline-comment-agent-option").click();
		expect(await editor.inputValue()).toBe("Look at vault and answer in context\n@Claude ");
		await editor.fill("Look at vault and answer in context\n@claude");
		expect(
			await card.locator(".inline-comment-editor .inline-comment-mention").innerText(),
		).toBe("@Claude");
		expect(
			await card.locator(".inline-comment-editor .inline-comment-ink span").innerText(),
		).toBe("@claude");
		await card.locator('[aria-label="Save changes"]').click();
		await page.waitForFunction(
			() => document.querySelectorAll(".inline-comment-body").length === 10,
		);
		expect((await recipients())[4]).toEqual([
			"Claude",
			false,
			"Look at vault and answer in context\n@claude",
		]);
		expect(
			await card.locator(".inline-comment-body .inline-comment-mention").last().innerText(),
		).toBe("@claude");
		await page.evaluate(async (note: string) => {
			const plugin = (window as any).app.plugins.plugins["margin-comments"];
			const [root] = await plugin.storage.getCommentsForFile(note);
			await plugin.editComment(root, "@Codex Edited");
		}, NOTE);
		expect((await recipients()).length).toBe(5);
		await checkLocalFileReply();
	});

	async function checkLocalFileReply() {
		const card = page.locator(".inline-comment-card").first();
		await card.hover();
		const input = card.locator(".inline-comment-replybox-input");
		await input.click();
		await card.locator('[aria-label="Reply without notifying an agent"]').click();
		const key = (key: string) =>
			input.evaluate(
				(el: HTMLTextAreaElement, key: string) =>
					el.dispatchEvent(
						new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
					),
				key,
			);
		await input.fill("See #sample");
		expect(await card.locator(".is-file-picker").innerText()).toContain("link only");
		await key("Escape");
		expect(await input.inputValue()).toBe("See #sample");
		await input.fill("See [[po");
		await key("ArrowDown");
		await key("Enter");
		expect(await input.inputValue()).toBe("See [[Study/Pods|Pods]] ");
		await card.locator(".inline-comment-send").click();
		const link = card.locator('.inline-comment-body a.internal-link[data-href="Study/Pods"]');
		await link.waitFor();
		expect(await link.innerText()).toBe("Pods");
		await card.locator('[aria-label="Edit reply"]').last().click();
		const editor = card.locator(".inline-comment-editor-input");
		await editor.fill("See [[Study/Pods|Pods]] and #vol");
		await card.locator('.inline-comment-editor [title="Study/Volumes.md"]').click();
		expect(await editor.inputValue()).toBe("See [[Study/Pods|Pods]] and [[Volumes]] ");
		await card.locator('[aria-label="Save changes"]').click();
		await page.waitForFunction(
			() =>
				document.querySelectorAll('.inline-comment-body a[data-href="Volumes"]').length ===
				1,
		);
		expect(await page.evaluate(() => (window as any).sent.length)).toBe(5);
		await link.click();
		await page.waitForFunction(
			() => window.app.workspace.getActiveFile()?.path === "Study/Pods.md",
		);
	}
});
