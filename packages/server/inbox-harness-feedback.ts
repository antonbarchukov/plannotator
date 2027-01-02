/**
 * Plannotator Inbox: the standing "Harness feedback" thread the window's quick capture writes in
 * (packages/inbox/harnessFeedback/).
 *
 *   POST /api/inbox/harness-feedback   `{ serverSession? }` → `{ message_id, thread_id }`
 *
 * Answers the open thread of that name in the harness's own project, starting it the first time (or after it was
 * archived). The words themselves go through the ordinary reply route (`POST /api/inbox/messages/:id/reply`) to
 * `message_id`, so delivery, replays and Take back are a reply's. `on()` is false where the project's folder is not on
 * this computer: the window then offers no capture.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { InboxProject } from "@plannotator/core/inbox-types";
import { checkServerSession, INBOX_SERVER_SESSION_MISMATCH_ERROR, serverSessionMismatchBody } from "@plannotator/core/server-session";
import type { InboxStore } from "@plannotator/shared/inbox/store";

export const INBOX_HARNESS_FEEDBACK_PATH = "/api/inbox/harness-feedback";
export const HARNESS_FEEDBACK_THREAD = "Harness feedback";

export function createInboxHarnessFeedback(options: {
  store: Pick<InboxStore, "openThreadNamed" | "sendMessage">;
  serverSession: string;
  resolveProject: (path: string) => Promise<InboxProject>;
  /** Read only by the server-session check, which takes what the wire gave. */
  readBody: (req: Request) => Promise<unknown>;
  json: (body: unknown, status?: number) => Response;
  /** Tests: the harness's folder. Default: `~/personal-repos/dotfiles`. */
  dir?: string;
}) {
  const { store, json } = options;
  const dir = options.dir ?? join(homedir(), "personal-repos", "dotfiles");
  const on = () => existsSync(dir);

  const route = async (req: Request, path: string): Promise<Response | null> => {
    if (path !== INBOX_HARNESS_FEEDBACK_PATH) return null;
    if (req.method !== "POST") return json({ error: "Use POST." }, 405);
    const body = await options.readBody(req);
    if (checkServerSession(body, options.serverSession) === "mismatch") return json(serverSessionMismatchBody(INBOX_SERVER_SESSION_MISMATCH_ERROR), 409);
    if (!on()) return json({ error: `${dir} is not on this computer.`, code: "project_not_found" }, 404);
    const project = await options.resolveProject(dir);
    // Nothing waits between the look and the write, so two windows capturing at once share one thread.
    const threadId =
      store.openThreadNamed(project.id, HARNESS_FEEDBACK_THREAD) ??
      store.sendMessage({
        project_id: project.id,
        author: { kind: "agent", host: null, session: null, name: "Plannotator" },
        thread: HARNESS_FEEDBACK_THREAD,
        subject: HARNESS_FEEDBACK_THREAD,
        body: "Feedback on the harness, captured from the Inbox.",
        // The Inbox's own note: no sound.
        launch_note: true,
      }).message.thread_id;
    return json({ message_id: threadId, thread_id: threadId });
  };

  return { on, route };
}
