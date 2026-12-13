const agents = ["Codex", "Claude"] as const;
type Agent = (typeof agents)[number];
export type Address = { agent: Agent; review: boolean };

export function address(text: string): Address | null {
	const match = /^@(codex|claude)(?=$|[\s,:])[\s,:]*/i.exec(text.trim());
	if (!match) return null;
	const request = text.trim().slice(match[0].length);
	return {
		agent: match[1].toLowerCase() === "codex" ? "Codex" : "Claude",
		review: /^review(?:\s*:[\s\S]*)?$/i.test(request),
	};
}

export function candidates(text: string): Agent[] {
	const prefix = text.replace(/^\s+/, "").toLowerCase();
	return prefix.startsWith("@")
		? agents.filter((name) => ("@" + name.toLowerCase()).startsWith(prefix))
		: [];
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
