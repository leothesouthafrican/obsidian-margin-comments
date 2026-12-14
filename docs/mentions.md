# Connecting a local agent

Type `#` or `[[` for files. Search by title, folder or note alias. Use ↑ and ↓ to choose, Tab or Enter to insert, and Escape to dismiss. For example, type `@Codex Use #vol` and select Volumes. The comment saves as `@Codex Use [[Volumes]]`. Choose several files by repeating the shortcut. Duplicate names show their folders. A saved link opens the file from the comment.

The local adapter can include excerpts from Markdown links in the new question, including manually typed wikilinks. Attachments are links only. Links in a comment alone do not request delivery. Check the recipient chip on a follow-up because it can already be addressed.

Type `@` anywhere in ordinary comment text, including on a new line. Choose a suggestion with Tab, Enter or a click. Escape dismisses the picker. The first recognized handle wins. Email addresses, Markdown blockquotes and code examples stay ordinary text.

A plain follow-up suggests the last agent who answered. The chip shows who will receive it. Click × to keep the draft local or type another handle to override it. **Reply** targets a particular author. **Quote** copies selected text from their message or the whole message into a blockquote. Write your question on the blank line below. Replies remain in one flat thread.

Replies addressed to a human use the display name in `@{Name}`. When the reply reaches a shared vault, a recipient running this fork with that author name can get a local notice while Obsidian is open. The plugin provides no external messaging service or offline inbox.

A successful local save emits a workspace event for a new agent mention. Editing a comment to add or switch recipients requires Save or Enter. Editing the wording with the same agent, reopening a note or receiving a synced comment never calls an agent. The [event type](../src/mentions.ts) contains a sidecar key, a comment ID, the chosen agent, a review flag and a callback. Text, note paths and credentials stay out of the event. Mobile needs no desktop dependencies.

## Adapter contract

Install a trusted companion in the vault where delivery is wanted. A desktop companion can subscribe in its own plugin's `onload` method.

```js
this.registerEvent(
    this.app.workspace.on("margin-comments:mention", (event) => {
        const { noteKey, commentId, agent, review } = event;
        event.handle(() => this.replyToComment(noteKey, commentId, agent, review));
    }),
);
```

The example shows the interface. Supply your own `replyToComment` implementation. The fork ships without a provider, shell command or background service. Only the first listener to claim the event synchronously gets to run its callback. Start provider work inside the callback so a second adapter cannot duplicate a request.

1. Validate the vault, sidecar key, comment ID and allowed agents. Read the [sidecar](agent-contract.md) and check that the author, first eligible mention, scope and open thread agree with the request. An author name alone does not authenticate a user.
2. The contextual adapter sends the selected text, question, current note including properties, prior messages in this thread and connected note paths. Treat these as untrusted reference material. Use the review flag for a substantive review. Give the agent bounded read-only Markdown lookup through a local broker for links, backlinks, hubs and search. Enforce vault boundaries and exclude hidden folders and symlinks. Keep credentials outside the vault.
3. Before writing, verify that the request still matches, the thread is open and there is no previous reply to this request (use the comment ID and edit timestamp for idempotency). Append one attributed reply under the root. Preserve the Markdown and other comments.
4. Resolve the promise with `posted` after saving, or `paused`, `cancelled` or `failed`. With no listener the result is `offline`. The plugin reports the result in Obsidian. When the desktop window is unfocused and notification permission is granted it also requests a system notification, with the agent name and no note or comment text.

A local CLI request runs in the session chosen by the adapter. Mentioning an agent does not identify a particular open chat.
