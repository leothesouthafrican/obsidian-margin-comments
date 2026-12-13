import { address, mentionToken, candidates, replyText, type Agent } from "../mentions";

// A textarea has one text style. An inert mirror tints only the token under
// the caret and leaves native selection, undo, IME and screen readers intact.
function highlightDraft(input: HTMLTextAreaElement): void {
	let layer: HTMLElement | undefined;
	let observer: ResizeObserver | undefined;
	function paint() {
		const token = mentionToken(input.value);
		if (!token || !input.isConnected || !input.clientWidth) {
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
		const start = token.index + token[0].indexOf("@");
		const end = start + token[1].length + 1;
		layer.empty();
		layer.appendText(input.value.slice(0, start));
		layer.createSpan({ text: input.value.slice(start, end) });
		layer.appendText(input.value.slice(end) + " ");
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
	reposition?: () => void,
	previous?: string,
): () => void {
	const panel = createDiv({ cls: "inline-comment-agents" });
	input.after(panel);
	const id = "ic-" + crypto.randomUUID();
	panel.id = id;
	input.setAttribute("aria-controls", id);
	input.setAttribute("aria-autocomplete", "list");
	let selected = 0;
	let choices: string[] = [];
	function choose(name: string) {
		const end = input.selectionStart;
		const start = input.value.lastIndexOf("@", end - 1);
		if (start < 0) return;
		input.setRangeText("@" + name + " ", start, end, "end");
		input.focus();
		input.dispatchEvent(new Event("input", { bubbles: true }));
	}
	function draw() {
		panel.empty();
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
			choices.forEach((name, index) => {
				const item = panel.createDiv({
					cls: "inline-comment-agent-option",
					text: "@" + name,
					attr: {
						role: "option",
						id: id + "-" + index,
						"aria-selected": String(index === selected),
					},
				});
				if (index === selected) input.setAttribute("aria-activedescendant", item.id);
				item.addEventListener("mousedown", (e) => e.preventDefault());
				item.addEventListener("click", (e) => {
					e.stopPropagation();
					choose(name);
				});
			});
		}
		reposition?.();
	}
	function update() {
		selected = 0;
		choices = address(input.value)
			? []
			: candidates(input.value.slice(0, input.selectionStart));
		draw();
	}
	input.addEventListener("input", update);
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
