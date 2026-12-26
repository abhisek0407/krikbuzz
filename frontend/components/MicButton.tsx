"use client";

import { useRef, useState } from "react";
import { Mic, MicOff, Loader2 } from "lucide-react";
import { api } from "@/lib/api";

interface MicButtonProps {
  lang: string;
  onTranscript: (text: string, provider: string) => void;
  onError?: (msg: string) => void;
  disabled?: boolean;
  label?: string;
}

type SpeechRecCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

const BROWSER_LANG: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  ta: "ta-IN",
  te: "te-IN",
};

/**
 * Shared STT Mic Button used by both Fan Chat and Voice "Ask the match" (+30 pt Bonus).
 * Primary: MediaRecorder -> POST /api/voice/transcribe (Sarvam Saaras STT).
 * Fallback: Browser Web Speech API SpeechRecognition.
 */
export function MicButton({ lang, onTranscript, onError, disabled, label = "Voice input" }: MicButtonProps) {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  function startBrowserSpeechFallback() {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecCtor;
      webkitSpeechRecognition?: SpeechRecCtor;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      onError?.("Voice input isn't supported in this browser. Try Chrome or type your message.");
      return;
    }
    const recognition = new Rec();
    recognition.lang = BROWSER_LANG[lang] || "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setRecording(true);
    recognition.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript?.trim();
      if (text) onTranscript(text, "browser");
    };
    recognition.onerror = () => {
      onError?.("Could not capture speech. Please try again.");
      setRecording(false);
    };
    recognition.onend = () => {
      setRecording(false);
    };
    try {
      recognition.start();
    } catch {
      setRecording(false);
    }
  }

  async function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  }

  async function toggleRecording() {
    if (disabled || transcribing) return;
    if (recording) {
      await stopRecording();
      return;
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      startBrowserSpeechFallback();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        // Strip ";codecs=opus" so backend & Sarvam receive a clean MIME type (e.g. "audio/webm")
        const rawMime = recorder.mimeType || "audio/webm";
        const baseMime = rawMime.split(";")[0].trim() || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: baseMime });
        chunksRef.current = [];
        if (blob.size < 200) {
          onError?.("Recording was too short. Tap mic and speak for a second or two.");
          return;
        }
        setTranscribing(true);
        try {
          const res = await api.transcribeVoice(blob, lang);
          if (!res.fallback) {
            if (res.text) {
              onTranscript(res.text, res.provider);
            } else {
              onError?.("No speech detected — please speak closer to the mic and try again.");
            }
          } else {
            onError?.(res.detail || "Voice server unavailable; please try typing your question.");
          }
        } catch {
          onError?.("Transcription failed. Please try typing your message.");
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start();
      setRecording(true);
    } catch {
      // Fallback to browser SpeechRecognition if MediaRecorder fails (e.g. missing codec)
      onError?.("Microphone access denied or unavailable.");
    }
  }

  return (
    <button
      type="button"
      onClick={toggleRecording}
      disabled={disabled || transcribing}
      title={recording ? "Stop recording" : label}
      aria-label={recording ? "Stop voice recording" : label}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition focus:outline-none focus:ring-2 focus:ring-pitch-500 disabled:opacity-50 ${
        recording
          ? "animate-pulse border-red-500 bg-red-600 text-white"
          : "border-slate-700 bg-stadium-950 text-slate-300 hover:border-pitch-500 hover:text-pitch-400"
      }`}
    >
      {transcribing ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : recording ? (
        <MicOff className="h-4 w-4" />
      ) : (
        <Mic className="h-4 w-4" />
      )}
    </button>
  );
}
