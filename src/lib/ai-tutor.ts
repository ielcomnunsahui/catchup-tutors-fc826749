/** Shared rules for the AI tutor chat: what is sent, and how the streamed reply is read. */
export type TutorRole = "user" | "assistant";
export type TutorMessage = { role: TutorRole; content: string };
export type TutorAction = "chat" | "steps" | "eli10" | "practice" | "resources";
export type TutorContext = { page: "quiz" | "resources" | "dashboard"; exam?: string; subject?: string; topic?: string };

export const MAX_TUTOR_MESSAGES = 10;
export const MAX_QUESTION_CHARS = 1500;
export const MAX_MESSAGE_CHARS = 4000;

export const TUTOR_ACTIONS: { id: Exclude<TutorAction, "chat">; label: string; fallback: string; needsSubject: boolean }[] = [
  { id: "steps", label: "Step-by-step", fallback: "Explain that step by step.", needsSubject: true },
  { id: "eli10", label: "Explain like I'm 10", fallback: "Explain that like I'm 10.", needsSubject: true },
  { id: "practice", label: "3 practice questions", fallback: "Give me 3 similar practice questions.", needsSubject: true },
  { id: "resources", label: "What to study next", fallback: "Recommend what I should study next.", needsSubject: false },
];

/** Keeps only the latest messages, starting on a student message, each within the size the service accepts. */
export function trimConversation(messages: TutorMessage[], max = MAX_TUTOR_MESSAGES): TutorMessage[] {
  const kept = messages
    .filter((m) => m.content.trim().length > 0)
    .slice(-max)
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_MESSAGE_CHARS) }));
  while (kept.length && kept[0].role !== "user") kept.shift();
  return kept;
}

export type TutorEvent =
  | { type: "meta"; remaining: number | null }
  | { type: "delta"; text: string }
  | { type: "done" }
  | { type: "error"; message: string };

export function parseTutorEvent(line: string): TutorEvent {
  const event: unknown = JSON.parse(line);
  if (typeof event === "object" && event !== null && "type" in event) {
    const e = event as Record<string, unknown>;
    if (e.type === "done") return { type: "done" };
    if (e.type === "meta") return { type: "meta", remaining: typeof e.remaining === "number" ? e.remaining : null };
    if (e.type === "delta" && typeof e.text === "string") return { type: "delta", text: e.text };
    if (e.type === "error" && typeof e.message === "string") return { type: "error", message: e.message };
  }
  throw new Error("The tutor's reply could not be read.");
}

export async function readTutorStream(
  response: Response,
  onText: (text: string) => void,
  onRemaining: (remaining: number | null) => void,
) {
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error ?? "The AI tutor is unavailable. Please try again later.");
  }
  if (!response.body) throw new Error("No reply was received from the tutor.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "", text = "", done = false;
  const handle = (line: string) => {
    if (!line.trim()) return;
    const event = parseTutorEvent(line);
    if (event.type === "error") throw new Error(event.message);
    if (event.type === "meta") onRemaining(event.remaining);
    if (event.type === "done") done = true;
    if (event.type === "delta") { text += event.text; onText(text); }
  };
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      let index: number;
      while ((index = buffer.indexOf("\n")) >= 0) { handle(buffer.slice(0, index)); buffer = buffer.slice(index + 1); }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handle(buffer);
    if (!done) throw new Error("The tutor's reply was interrupted. Please try again.");
  } finally { reader.releaseLock(); }
}

/** Lets any button on the page open the tutor with a question already asked. */
export const ASK_TUTOR_EVENT = "ai-tutor:ask";
export const askTutor = (text: string, action: TutorAction = "chat") =>
  window.dispatchEvent(new CustomEvent(ASK_TUTOR_EVENT, { detail: { text, action } }));
