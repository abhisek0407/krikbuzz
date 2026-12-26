import { getApiBase } from "./api";

const LANG_MAP: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  ta: "ta-IN",
  te: "te-IN",
};

interface QueueItem {
  audioUrl?: string | null;
  text: string;
  lang: string;
}

/**
 * Live-edge audio commentary playback queue.
 * Skips stale clips if the queue falls > 1 ball behind live play.
 */
export class LiveAudioQueue {
  private queue: QueueItem[] = [];
  private playing = false;
  private currentAudio: HTMLAudioElement | null = null;
  private enabled = false;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clear();
    }
  }

  enqueue(item: QueueItem): void {
    if (!this.enabled) return;
    // Keep only the latest pending clip so voice commentary stays synced with live play
    if (this.queue.length >= 1) {
      this.queue = [];
    }
    this.queue.push(item);
    if (!this.playing) {
      void this.playNext();
    }
  }

  playImmediate(item: QueueItem): void {
    this.clear();
    this.queue.push(item);
    void this.playNext(true);
  }

  clear(): void {
    this.queue = [];
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    this.playing = false;
  }

  private async playNext(force = false): Promise<void> {
    if ((!this.enabled && !force) || this.queue.length === 0) {
      this.playing = false;
      return;
    }
    this.playing = true;
    const item = this.queue.shift()!;

    if (item.audioUrl) {
      try {
        await this.playUrl(`${getApiBase()}${item.audioUrl}`);
        void this.playNext();
        return;
      } catch {
        // Fallback to browser SpeechSynthesis
      }
    }

    await this.speakFallback(item.text, item.lang);
    void this.playNext();
  }

  private playUrl(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const audio = new Audio(url);
      this.currentAudio = audio;
      audio.onended = () => {
        this.currentAudio = null;
        resolve();
      };
      audio.onerror = () => {
        this.currentAudio = null;
        reject(new Error("Audio playback failed"));
      };
      audio.play().catch((err) => {
        this.currentAudio = null;
        reject(err);
      });
    });
  }

  private speakFallback(text: string, lang: string): Promise<void> {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = LANG_MAP[lang] || "en-IN";
      utter.rate = 1.05;
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    });
  }
}
