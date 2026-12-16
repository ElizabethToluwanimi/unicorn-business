"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, FileUp, LoaderCircle, Mic, MicOff, XCircle } from "lucide-react";
import { readNote } from "@/app/actions/scan";
import { uploadDocument } from "@/lib/upload";
import { cn } from "@/lib/cn";
import { useClientValue } from "@/lib/use-client-value";
import { Card, Notice } from "../ui/basics";
import { Button } from "../ui/button";
import { TextArea } from "../ui/field";
type Item = {
  key: number;
  name: string;
  state: "uploading" | "reading" | "done" | "failed" | "existing";
  text?: string;
  id?: string;
  file: File;
};
type Speech = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult:
    | ((e: {
        resultIndex: number;
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
let k = 0;
const hasSpeech = () => "SpeechRecognition" in window || "webkitSpeechRecognition" in window;
export function Capture({
  start,
  aiReady,
  left,
}: {
  start: "notebook" | "receipt" | "note";
  aiReady: boolean;
  left: number | null;
}) {
  const router = useRouter(),
    [tab, setTab] = useState(start),
    [items, setItems] = useState<Item[]>([]),
    [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState<string | null>(null),
    [listening, setListening] = useState(false),
    canSpeak = useClientValue(hasSpeech, false),
    rec = useRef<Speech | null>(null),
    cam = useRef<HTMLInputElement>(null),
    pick = useRef<HTMLInputElement>(null);
  useEffect(() => () => rec.current?.stop(), []);
  const set = (key: number, x: Partial<Item>) => setItems((a) => a.map((i) => (i.key === key ? { ...i, ...x } : i)));
  const run = async (i: Item) => {
    set(i.key, { state: "uploading", text: undefined });
    let id = i.id;
    if (!id) {
      const u = await uploadDocument(i.file, tab === "receipt" ? "receipt" : "notebook");
      if (!u.ok) return set(i.key, { state: "failed", text: u.error });
      id = u.data.id;
      if (u.data.existing)
        return set(i.key, { state: "existing", id, text: "You already uploaded this. Open it to see its records." });
    }
    set(i.key, { state: "reading", id });
    try {
      const r = await fetch(`/api/scan/${id}/process`, { method: "POST" }),
        j = await r.json();
      if (r.ok)
        set(i.key, {
          state: "done",
          text: `${j.found} ${j.found === 1 ? "record" : "records"} found. Review before importing.`,
        });
      else set(i.key, { state: "failed", text: j.error });
    } catch {
      set(i.key, { state: "failed", text: "The connection dropped. The picture is saved, so you can try again." });
    }
  };
  const add = async (files: FileList | null) => {
    const list = [...(files ?? [])]
      .slice(0, 20)
      .map((file): Item => ({ key: ++k, name: file.name || "Photo", state: "uploading", file }));
    if (!list.length) return;
    setItems((a) => [...list, ...a]);
    for (const i of list) await run(i);
    router.refresh();
    if (list.length === 1)
      setItems((a) => {
        const x = a.find((y) => y.key === list[0].key);
        if (x?.id && (x.state === "done" || x.state === "existing")) router.push(`/scan/${x.id}`);
        return a;
      });
  };
  const speak = () => {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const w = window as unknown as Record<string, new () => Speech>;
    const r = new (w.SpeechRecognition ?? w.webkitSpeechRecognition)();
    r.lang = "en-NG";
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      let s = "";
      for (let i = e.resultIndex; i < e.results.length; i++)
        if (e.results[i].isFinal) s += e.results[i][0].transcript.trim();
      if (s) setText((t) => (t ? `${t}\n${s}` : s));
    };
    r.onerror = (e) =>
      setErr(
        e.error === "not-allowed"
          ? "Allow the microphone in your browser settings to speak your records."
          : "We did not catch that. Try again, or type it.",
      );
    r.onend = () => setListening(false);
    rec.current = r;
    setErr(null);
    setListening(true);
    r.start();
  };
  return (
    <Card>
      <div role="tablist" aria-label="What to add" className="bg-page mb-5 grid grid-cols-3 gap-1 rounded-lg p-1">
        {(
          [
            ["notebook", "Notebook"],
            ["receipt", "Receipt"],
            ["note", "Type or say"],
          ] as const
        ).map(([t, l]) => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "min-h-11 rounded-md px-1 text-sm font-semibold",
              tab === t ? "text-navy bg-white shadow-sm" : "text-muted",
            )}
          >
            {l}
          </button>
        ))}
      </div>
      {tab !== "note" ? (
        <div className="space-y-4">
          <p className="text-muted">
            {tab === "notebook"
              ? "Photograph one page at a time, flat and in good light. Both tables and rough notes are fine."
              : "Add a photo or PDF of something you bought. You will choose whether it was an expense or stock."}
          </p>
          {!aiReady && (
            <Notice tone="warn">
              Automatic reading is not switched on yet. You can still upload a page and type in what it says next to the
              picture.
            </Notice>
          )}
          {aiReady && left !== null && (
            <p className="text-muted text-sm">
              {left === 0
                ? "You have no scans left this month. Pictures are still saved, and you can type in what they say."
                : `${left} ${left === 1 ? "scan" : "scans"} left this month.`}
            </p>
          )}
          <input
            ref={cam}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            tabIndex={-1}
            aria-label="Take a photo"
            onChange={(e) => {
              void add(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={pick}
            type="file"
            multiple
            accept={
              tab === "receipt" ? "image/jpeg,image/png,image/webp,application/pdf" : "image/jpeg,image/png,image/webp"
            }
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose files"
            onChange={(e) => {
              void add(e.target.files);
              e.target.value = "";
            }}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Button onClick={() => cam.current?.click()}>
              <Camera className="size-5" aria-hidden />
              Take a photo
            </Button>
            <Button variant="outline" onClick={() => pick.current?.click()}>
              <FileUp className="size-5" aria-hidden />
              Choose files
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            rec.current?.stop();
            setBusy(true);
            setErr(null);
            try {
              const r = await readNote(text);
              if (r.ok) router.push(`/scan/${r.data.id}`);
              else {
                setErr(r.error);
                setBusy(false);
              }
            } catch {
              setErr("We could not reach BizMind. Your note is still here. Try again.");
              setBusy(false);
            }
          }}
        >
          <TextArea
            label="What happened?"
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={"Sarah 2 dresses 60k paid 40k\ntransport 3k"}
            hint="Put each thing on its own line. Start with a date if it was not today."
            maxLength={5000}
          />
          {err && <Notice tone="bad">{err}</Notice>}
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="submit" busy={busy}>
              Read my note
            </Button>
            {canSpeak && (
              <Button variant="outline" onClick={speak} aria-pressed={listening}>
                {listening ? (
                  <MicOff className="text-bad size-5" aria-hidden />
                ) : (
                  <Mic className="size-5" aria-hidden />
                )}
                {listening ? "Stop listening" : "Say it instead"}
              </Button>
            )}
          </div>
        </form>
      )}
      {items.length > 0 && (
        <ul className="border-line mt-5 border-t" aria-live="polite">
          {items.map((i) => (
            <li key={i.key} className="border-line flex items-center gap-3 border-b py-3 last:border-0">
              {i.state === "failed" ? (
                <XCircle className="text-bad size-5 shrink-0" aria-hidden />
              ) : i.state === "done" || i.state === "existing" ? (
                <CheckCircle2 className="text-good size-5 shrink-0" aria-hidden />
              ) : (
                <LoaderCircle className="text-navy size-5 shrink-0 animate-spin" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{i.name}</p>
                <p className="text-muted text-sm">
                  {i.text ??
                    (i.state === "uploading" ? "Uploading" : "Reading the page. This can take up to a minute.")}
                </p>
              </div>
              {i.state === "failed" && (
                <Button size="sm" variant="outline" onClick={() => void run(i).then(() => router.refresh())}>
                  Try again
                </Button>
              )}
              {i.id && i.state !== "reading" && (
                <Button asChild size="sm" variant={i.state === "failed" ? "quiet" : "outline"}>
                  <Link href={`/scan/${i.id}`}>Open</Link>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
