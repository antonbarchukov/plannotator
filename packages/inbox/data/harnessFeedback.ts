/** Quick capture's Send: the standing thread (server inbox-harness-feedback.ts), then an ordinary reply in it. Answers the thread. */
import { apiPost, inboxApi } from '../api';
import { inboxUrl } from '../inboxUrl';

export async function sendHarnessFeedback(words: string, idempotency_key: string): Promise<string> {
  const { message_id, thread_id } = await apiPost<{ message_id: string; thread_id: string }>(inboxUrl('/harness-feedback'), {});
  await inboxApi.reply(message_id, { idempotency_key, words, questions: [] });
  return thread_id;
}
