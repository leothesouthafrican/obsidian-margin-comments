const agents = ["Codex", "Claude"] as const;
export type Agent = (typeof agents)[number];
export type Address = { agent: Agent; review: boolean };

// Keep offsets intact so completion replaces a single token, even in a multiline draft.
function outsideCode(text: string): string {
	return text.replace(
		/^(?:[ \t]*>.*|[ \t]*(?:```|~~~)[^\n]*\n[\s\S]*?(?:^[ \t]*(?:```|~~~)[^\n]*|(?![\s\S])))|`[^`\n]*`|\[[^\]\n]*\]\([^\n)]*\)/gm,
		(part) => " ".repeat(part.length),
	);
}

// A file title can itself contain an agent handle. It must never choose a recipient.
const wikiLink = /\[\[([^\n[\]]+)\]\]/g;
function prose(text: string): string {
	return outsideCode(text).replace(wikiLink, (link) => " ".repeat(link.length));
}

export function fileTokens(text: string) {
	const tokens: { start: number; end: number; target: string }[] = [];
	const visible = outsideCode(text);
	const pattern = new RegExp(wikiLink);
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(visible))) {
		if (/[!\\]/.test(visible.charAt(match.index - 1))) continue;
		tokens.push({
			start: match.index,
			end: pattern.lastIndex,
			target: match[1].split(/[|#]/)[0].trim(),
		});
	}
	return tokens;
}

export function fileQuery(before: string) {
	const part = /(?:^|[\s(])(#|\[\[)([^\n#[\]|`]*$)/.exec(prose(before));
	if (!part || /^\s|\s@/.test(part[2])) return null;
	const start = before.length - part[1].length - part[2].length;
	const line = before.slice(before.lastIndexOf("\n") + 1, start);
	if (line.split("`").length % 2 === 0) return null;
	return { start, query: part[2] };
}

export type Choice = { label: string; insert: string; path?: string };
function fileRank(name: string, aliases: string[], path: string, term: string) {
	if (name === term) return 0;
	if (name.startsWith(term)) return 1;
	if (aliases.some((a) => a.toLowerCase().startsWith(term))) return 2;
	if (name.includes(term)) return 3;
	if (path.toLowerCase().includes(term) || aliases.some((a) => a.toLowerCase().includes(term)))
		return 4;
	return -1;
}

export function fileChoices(files: { path: string; aliases: string[] }[], query: string): Choice[] {
	const names = new Map<string, number>();
	const term = query.toLowerCase();
	const matches = [];
	for (const { path, aliases } of files) {
		if (/(^|\/)\.|[[\]|#^\n\r]/.test(path)) continue;
		const target = path.replace(/\.md$/i, "");
		const label = target.slice(target.lastIndexOf("/") + 1);
		const key = label.toLowerCase();
		names.set(key, (names.get(key) ?? 0) + 1);
		const rank = fileRank(key, aliases, path, term);
		if (rank >= 0) matches.push({ label, key, target, path, rank });
	}
	return matches
		.sort(
			(a, b) =>
				a.rank - b.rank ||
				Number(!a.path.endsWith(".md")) - Number(!b.path.endsWith(".md")) ||
				(term ? a.label.length - b.label.length : 0) ||
				a.label.localeCompare(b.label) ||
				a.path.localeCompare(b.path),
		)
		.slice(0, 6)
		.map(({ label, key, path, target }) => ({
			label,
			path,
			insert:
				"[[" +
				(names.get(key) === 1
					? label
					: (target.includes("/") ? target : path) + "|" + label) +
				"]]",
		}));
}

export function mentionToken(text: string): RegExpExecArray | null {
	return /(?:^|[\s(])@(codex|claude)(?=$|[\s,:;!?)\]]|\.(?=\s|$))/i.exec(prose(text));
}

export function address(text: string): Address | null {
	const match = mentionToken(text);
	if (!match) return null;
	const end = match.index + match[0].length;
	const request = (
		text.slice(0, end - match[1].length - 1).replace(/\s+$/, "") +
		" " +
		text.slice(end).replace(/^[\s,:]+/, "")
	).trim();
	return {
		agent: match[1].toLowerCase() === "codex" ? "Codex" : "Claude",
		review: /^review(?:\s*:[\s\S]*)?$/i.test(request),
	};
}

export function candidates(text: string): Agent[] {
	const part = /(?:^|[\s(])@([a-z]*)$/i.exec(prose(text));
	return part
		? agents.filter((name) => name.toLowerCase().startsWith(part[1].toLowerCase()))
		: [];
}

export function authorAgent(author: string): Agent | null {
	const name = author.split(" · ").pop()?.trim().toLowerCase();
	if (name === "claude code" || name === "claude") return "Claude";
	return name === "codex" ? "Codex" : null;
}

export function replyText(text: string, recipient: Agent | null): string {
	return recipient && !/(?:^|[\s(])@/.test(prose(text))
		? "@" + recipient + (text.startsWith("> ") ? "\n\n" : " ") + text
		: text;
}

export function quoteText(text: string): string {
	return text
		.trim()
		.split("\n")
		.map((line) => "> " + line)
		.join("\n");
}

export type Outcome = "posted" | "failed" | "paused" | "cancelled" | "offline";
export type MentionEvent = Address & {
	noteKey: string;
	commentId: string;
	handle: (work: () => Promise<Outcome>) => void;
};

/** A listener must claim synchronously, before starting the potentially billable call. */
export async function deliver(
	to: Address,
	noteKey: string,
	commentId: string,
	emit: (event: MentionEvent) => void,
): Promise<Outcome> {
	let pending: Promise<Outcome> | undefined;
	let accepting = true;
	try {
		emit({
			...to,
			noteKey,
			commentId,
			handle(work) {
				if (accepting && !pending) pending = Promise.resolve().then(work);
			},
		});
	} catch {
		if (!pending) return "failed";
	} finally {
		accepting = false;
	}
	return pending ? pending.catch(() => "failed" as const) : "offline";
}
