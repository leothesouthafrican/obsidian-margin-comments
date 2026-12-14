import { parseFrontMatterAliases, type App } from "obsidian";
import {
	address,
	mentionToken,
	candidates,
	replyText,
	fileTokens,
	fileQuery,
	fileChoices,
	type Choice,
	type Agent,
} from "../mentions";

// The inert mirror tints mentions while keeping native selection, undo and IME.
function highlightDraft(input: HTMLTextAreaElement): void {
	let layer: HTMLElement | undefined;
	let observer: ResizeObserver | undefined;
	function paint() {
		const token = mentionToken(input.value);
		const marks = fileTokens(input.value).map(({ start, end }) => ({
			start,
			end,
			cls: "inline-comment-file-ink",
		}));
		if (token) {
			const start = token.index + token[0].indexOf("@");
			marks.push({
				start,
				end: start + token[1].length + 1,
				cls: "inline-comment-agent-ink",
			});
		}
		if (!marks.length || !input.isConnected || !input.clientWidth) {
			layer?.remove();
			layer = undefined;
			return;
		}
		if (!layer) {
			layer = createDiv({ cls: "inline-comment-ink", attr: { "aria-hidden": "true" } });
			input.after(layer);
		}
		const css = input.ownerDocument.win.getComputedStyle(input);
		Object.assign(layer.style, {
			left: input.offsetLeft + input.clientLeft + "px",
			top: input.offsetTop + input.clientTop + "px",
			width: input.clientWidth + "px",
			height: input.clientHeight + "px",
			padding: css.padding,
			font: css.font,
			lineHeight: css.lineHeight,
			letterSpacing: css.letterSpacing,
			wordSpacing: css.wordSpacing,
			whiteSpace: css.whiteSpace,
			overflowWrap: css.overflowWrap,
			wordBreak: css.wordBreak,
			tabSize: css.tabSize,
			direction: css.direction,
			textAlign: css.textAlign,
		});
		layer.empty();
		let cursor = 0;
		for (const { start, end, cls } of marks.sort((a, b) => a.start - b.start)) {
			layer.appendText(input.value.slice(cursor, start));
			layer.createSpan({ cls, text: input.value.slice(start, end) });
			cursor = end;
		}
		layer.appendText(input.value.slice(cursor) + " ");
		layer.scrollTop = input.scrollTop;
		layer.scrollLeft = input.scrollLeft;
	}
	input.addEventListener("input", paint);
	input.addEventListener("scroll", paint);
	input.addEventListener("focus", () => {
		observer?.disconnect();
		observer = new ResizeObserver(paint);
		observer.observe(input);
		paint();
	});
	input.addEventListener("blur", () => {
		observer?.disconnect();
	});
	paint();
}

export function attachMentions(
	input: HTMLTextAreaElement,
	app: App,
	reposition?: () => void,
	previous?: string,
): () => void {
	const panel = createDiv({ cls: "inline-comment-agents" });
	input.after(panel);
	const id = "ic-" + crypto.randomUUID();
	panel.id = id;
	input.setAttribute("aria-controls", id);
	input.setAttribute("aria-autocomplete", "list");
	input.setAttribute("aria-description", "Type @ for agents or # for files.");
	let selected = 0;
	let choices: Choice[] = [];
	let start = 0;
	let end = 0;
	let files: Parameters<typeof fileChoices>[0] | undefined;
	function choose(choice: Choice) {
		if (input.selectionStart !== end || input.selectionEnd !== end) return;
		const after = input.value.slice(end);
		const close = choice.path && after.startsWith("]]") ? 2 : 0;
		const space = /^[\s,.:;?!)]/.test(after.slice(close)) ? "" : " ";
		input.setRangeText(choice.insert + space, start, end + close, "end");
		input.focus();
		input.dispatchEvent(new Event("input", { bubbles: true }));
	}
	function draw() {
		panel.empty();
		panel.removeClass("is-file-picker");
		input.removeAttribute("aria-activedescendant");
		panel.hide();
		const implicit = input.dataset.recipient as Agent | undefined;
		const to = address(replyText(input.value, implicit ?? null));
		if (to && !choices.length) {
			panel.show();
			panel.setAttribute("role", "status");
			panel.createSpan({ cls: "inline-comment-mention", text: "@" + to.agent });
			panel.createSpan({
				text:
					previous && address(previous)?.agent === to.agent
						? "Already addressed · no resend"
						: to.review
							? "Review · note, thread and vault lookup"
							: "Note, thread and vault lookup",
			});
			const refs = fileTokens(input.value);
			if (refs.length) {
				const notes = new Set(
					refs
						.map((ref) => app.metadataCache.getFirstLinkpathDest(ref.target, ""))
						.filter((f) => f?.extension === "md"),
				);
				panel.createSpan({
					text: notes.size
						? "+ " + notes.size + (notes.size === 1 ? " linked note" : " linked notes")
						: "Links only",
				});
			}
			if (implicit && !address(input.value)) {
				const remove = panel.createEl("button", {
					cls: "clickable-icon",
					text: "×",
					attr: {
						"aria-label": "Reply without notifying an agent",
						title: "Keep reply local",
					},
				});
				remove.addEventListener("mousedown", (e) => e.preventDefault());
				remove.addEventListener("click", (e) => {
					e.stopPropagation();
					input.dataset.chosen = "true";
					input.dataset.recipient = "";
					input.focus();
					update();
				});
			}
		} else if (choices.length) {
			panel.show();
			panel.setAttribute("role", "listbox");
			if (choices[0].path) panel.addClass("is-file-picker");
			choices.forEach((choice, index) => {
				const item = panel.createDiv({
					cls: "inline-comment-agent-option",
					text: choice.label,
					attr: {
						role: "option",
						id: id + "-" + index,
						"aria-selected": String(index === selected),
					},
				});
				if (choice.path) {
					item.title = choice.path;
					item.createEl("small", {
						text: choice.path.endsWith(".md")
							? choice.path
							: choice.path + " · link only",
					});
				}
				if (index === selected) input.setAttribute("aria-activedescendant", item.id);
				item.addEventListener("mousedown", (e) => e.preventDefault());
				item.addEventListener("click", (e) => {
					e.stopPropagation();
					choose(choice);
				});
			});
			const active = panel.children[selected] as HTMLElement;
			if (choices[0].path) panel.scrollTop = active.offsetTop - panel.clientHeight / 2;
		}
		reposition?.();
	}
	function update() {
		selected = 0;
		end = input.selectionStart;
		const before = end === input.selectionEnd ? input.value.slice(0, end) : "";
		const part = fileQuery(before);
		if (part) {
			files ??= app.vault.getFiles().map((file) => ({
				path: file.path,
				aliases:
					file.extension === "md"
						? (parseFrontMatterAliases(
								app.metadataCache.getFileCache(file)?.frontmatter ?? null,
							) ?? [])
						: [],
			}));
			start = part.start;
			choices = fileChoices(files, part.query);
		} else {
			files = undefined;
			start = before.lastIndexOf("@");
			choices = address(input.value)
				? []
				: candidates(before).map((name) => ({ label: "@" + name, insert: "@" + name }));
		}
		draw();
	}
	input.addEventListener("input", update);
	input.addEventListener("selectionchange", () => {
		if (choices.length && (input.selectionStart !== end || input.selectionEnd !== end)) {
			choices = [];
			draw();
		}
	});
	highlightDraft(input);
	input.addEventListener("keydown", (event) => {
		if (
			event.isComposing ||
			event.shiftKey ||
			event.altKey ||
			event.ctrlKey ||
			event.metaKey ||
			!choices.length
		)
			return;
		if (!["Escape", "Enter", "Tab", "ArrowDown", "ArrowUp"].includes(event.key)) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		if (event.key === "Enter" || event.key === "Tab") {
			choose(choices[selected]);
			return;
		}
		if (event.key === "Escape") choices = [];
		else
			selected =
				(selected + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
		draw();
	});
	update();
	return update;
}

/** Decorate sanitized text without rewriting links, code, or a quoted agent's words. */
export function styleMention(target: HTMLElement, body: string): void {
	const to = address(body);
	if (!to) return;
	const walk = target.ownerDocument.createTreeWalker(target, NodeFilter.SHOW_TEXT);
	for (let node = walk.nextNode(); node; node = walk.nextNode()) {
		if (node.parentElement?.closest("a,code,pre,blockquote")) continue;
		const text = node.textContent ?? "";
		if (address(text)?.agent !== to.agent) continue;
		const match = mentionToken(text);
		if (!match) continue;
		const token = (node as Text).splitText(match.index + match[0].indexOf("@"));
		token.splitText(to.agent.length + 1);
		token.replaceWith(createSpan({ cls: "inline-comment-mention", text: token.data }));
		return;
	}
}
