import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { GraduationCap, Loader2, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MathText } from "@/components/math-text";
import { supabase } from "@/integrations/supabase/client";
import {
  ASK_TUTOR_EVENT, MAX_QUESTION_CHARS, TUTOR_ACTIONS, readTutorStream, trimConversation,
  type TutorAction, type TutorContext, type TutorMessage,
} from "@/lib/ai-tutor";

const ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL || "https://mipbulqhxlleonoyjmyt.supabase.co"}/functions/v1/ai-tutor`;

/** Floating study helper. Mount once per page and pass what the student is looking at. */
export function AiTutor({ context }: { context: TutorContext }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);
  const [remaining, setRemaining] = useState<number | null | undefined>(undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const history = useRef<TutorMessage[]>([]);
  history.current = messages;
  const contextRef = useRef(context);
  contextRef.current = context;

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [messages, open, error]);

  const send = useCallback(async (text: string, action: TutorAction) => {
    const question = text.trim();
    if (!question || busy.current) return;
    if (question.length > MAX_QUESTION_CHARS) { setError(`Keep your question under ${MAX_QUESTION_CHARS.toLocaleString()} characters.`); return; }
    busy.current = true;
    setLoading(true); setError(""); setNeedsLogin(false);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setNeedsLogin(true); return; }
      const conversation = [...history.current, { role: "user" as const, content: question }];
      setMessages([...conversation, { role: "assistant", content: "" }]);
      setInput("");
      const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ action, messages: trimConversation(conversation), context: contextRef.current }),
      });
      await readTutorStream(
        response,
        (reply) => setMessages([...conversation, { role: "assistant", content: reply }]),
        setRemaining,
      );
    } catch (e) {
      // Drop the unanswered question so the next one is not sent after it.
      setMessages((current) => {
        const last = current[current.length - 1];
        if (last?.role === "assistant" && last.content.trim()) return current;
        setInput((typed) => typed || question);
        return current.slice(0, -2);
      });
      setError(e instanceof Error ? e.message : "The AI tutor could not answer. Please try again.");
    } finally { busy.current = false; setLoading(false); }
  }, []);

  useEffect(() => {
    const onAsk = (event: Event) => {
      const detail = (event as CustomEvent<{ text: string; action?: TutorAction }>).detail;
      setOpen(true);
      if (detail?.text) send(detail.text, detail.action ?? "chat");
    };
    window.addEventListener(ASK_TUTOR_EVENT, onAsk);
    return () => window.removeEventListener(ASK_TUTOR_EVENT, onAsk);
  }, [send]);

  const subjectHint = [context.topic, context.subject, context.exam].filter(Boolean).join(" · ");
  const hasSubject = messages.length > 0 || input.trim().length > 0 || !!context.topic || !!context.subject;
  const runAction = (action: (typeof TUTOR_ACTIONS)[number]) => {
    const about = messages.length === 0 && !input.trim() && (context.topic || context.subject)
      ? `${action.fallback.replace("that", context.topic ?? context.subject!).replace("similar practice questions", `practice questions on ${context.topic ?? context.subject}`)}`
      : action.fallback;
    send(input.trim() || about, action.id);
  };

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)} size="lg" className="fixed bottom-4 right-4 z-40 rounded-full shadow-lg" aria-label="Open the AI tutor">
        <GraduationCap /> Ask AI tutor
      </Button>
    );
  }

  return (
    <section
      role="dialog" aria-label="AI tutor"
      className="fixed bottom-4 right-4 z-40 flex h-[min(38rem,calc(100dvh-2rem))] w-[min(26rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl"
    >
      <header className="flex items-center justify-between gap-3 border-b bg-primary px-4 py-3 text-primary-foreground">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold"><GraduationCap className="size-4" /> AI tutor</p>
          <p className="truncate text-xs opacity-80">{subjectHint || "Ask about any subject or exam"}</p>
        </div>
        <Button variant="ghost" size="icon" className="size-8 shrink-0 text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground" onClick={() => setOpen(false)} aria-label="Close the AI tutor">
          <X />
        </Button>
      </header>

      <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {messages.length === 0 && (
          <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">
            Type a question you are stuck on, or tap one of the buttons below. I explain step by step and help you work it out yourself.
          </p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "ml-8 rounded-2xl rounded-br-sm bg-primary/10 p-3 text-sm" : "mr-4 rounded-2xl rounded-bl-sm border bg-background p-3 text-sm"}>
            {m.role === "user"
              ? <p className="whitespace-pre-wrap break-words">{m.content}</p>
              : m.content
                ? <MathText block className="leading-6">{m.content}</MathText>
                : <span className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Thinking…</span>}
          </div>
        ))}
        {needsLogin && (
          <p className="rounded-xl border border-dashed p-3 text-sm">
            Sign in to use the AI tutor. <Link className="font-semibold text-primary underline" to="/auth">Sign in</Link>
          </p>
        )}
        {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      </div>

      <div className="border-t p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {TUTOR_ACTIONS.map((action) => (
            <Button key={action.id} type="button" size="sm" variant="outline" className="h-7 rounded-full px-2.5 text-xs"
              disabled={loading || (action.needsSubject && !hasSubject)} onClick={() => runAction(action)}>
              {action.label}
            </Button>
          ))}
        </div>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); send(input, "chat"); }}>
          <Textarea
            value={input} onChange={(e) => setInput(e.target.value)} rows={2} maxLength={MAX_QUESTION_CHARS}
            placeholder="Type your question…" aria-label="Your question for the AI tutor" className="min-h-0 resize-none text-sm"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input, "chat"); } }}
          />
          <Button type="submit" size="icon" disabled={loading || !input.trim()} aria-label="Send question">
            {loading ? <Loader2 className="animate-spin" /> : <Send />}
          </Button>
        </form>
        <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
          {remaining === undefined ? "10 free messages a day · unlimited with premium." : remaining === null ? "Unlimited messages with your premium plan." : `${remaining} free message${remaining === 1 ? "" : "s"} left today · unlimited with premium.`}
          {" "}AI can make mistakes; check important points with your tutor.
        </p>
      </div>
    </section>
  );
}
