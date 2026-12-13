import { address, candidates } from "../mentions";

export function attachMentions(input: HTMLTextAreaElement, reposition?: () => void): () => void {
	const panel = createDiv({ cls: "inline-comment-agents" });
	input.after(panel);
	const id = "ic-" + crypto.randomUUID();
	panel.id = id;
	input.setAttribute("aria-controls", id);
	input.setAttribute("aria-autocomplete", "list");
	let selected = 0;
	let choices: string[] = [];
	function choose(name: string) {
		input.setRangeText("@" + name + " ", 0, input.value.length, "end");
		input.focus();
		input.dispatchEvent(new Event("input", { bubbles: true }));
	}
	function draw() {
		panel.empty();
		input.removeAttribute("aria-activedescendant");
		panel.hide();
		const to = address(input.value);
		if (to) {
			panel.show();
			panel.setAttribute("role", "status");
			panel.createSpan({ cls: "inline-comment-mention", text: "@" + to.agent });
			panel.createSpan({
				text: to.review ? "Sends the entire note" : "Sends the selection and question",
			});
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
		choices = address(input.value) ? [] : candidates(input.value);
		draw();
	}
	input.addEventListener("input", update);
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

/** Only style the leading text node. Markdown links, code and quoted examples stay intact. */
export function styleMention(target: HTMLElement, body: string): void {
	const to = address(body);
	if (!to) return;
	const node = target.querySelector("p")?.firstChild;
	if (
		node?.nodeType !== Node.TEXT_NODE ||
		!node.textContent?.toLowerCase().startsWith("@" + to.agent.toLowerCase())
	)
		return;
	const token = (node as Text).splitText(to.agent.length + 1);
	const badge = createSpan({ cls: "inline-comment-mention", text: node.textContent });
	token.before(badge);
	node.remove();
}
