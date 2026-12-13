const agents = ["Codex", "Claude"] as const;
export type Agent = (typeof agents)[number];
export type Address = { agent: Agent; review: boolean };

// Keep offsets intact so completion replaces a single token, even in a multiline draft.
function prose(text: string): string {
	return text.replace(
		/^(?:[ \t]*>.*|[ \t]*(?:```|~~~)[^\n]*\n[\s\S]*?(?:^[ \t]*(?:```|~~~)[^\n]*|(?![\s\S])))|`[^`\n]*`|\[[^\]\n]*\]\([^\n)]*\)/gm,
		(part) => " ".repeat(part.length),
	);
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
