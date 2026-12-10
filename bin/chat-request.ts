export const maxChatBodyBytes = 8_192;
export const maxChatHistoryLength = 6;
export const maxChatTurnLength = 1_200;

export type ChatTurn = { role: 'user' | 'assistant'; content: string };

export function serializeChatRequest(message: string, history: ChatTurn[], pathname: string): string {
  const recent = history.slice(-maxChatHistoryLength).map(({ role, content }) => ({
    role,
    content: content.slice(0, maxChatTurnLength).replace(/[\uD800-\uDBFF]$/, ''),
  }));
  const encoder = new TextEncoder();
  let body = JSON.stringify({ message, history: recent, pathname });
  while (recent.length && encoder.encode(body).byteLength > maxChatBodyBytes) {
    recent.shift();
    body = JSON.stringify({ message, history: recent, pathname });
  }
  return body;
}
