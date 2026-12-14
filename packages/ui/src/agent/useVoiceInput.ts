/** 语音输入（Web Speech API 渐进增强：浏览器不支持时静默降级为不可用状态） */
import { ref } from 'vue';

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}

export function useVoiceInput(onText: (text: string) => void) {
  const listening = ref(false);
  const win = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  const supported = Boolean(Ctor);
  let rec: SpeechRecognitionLike | null = null;

  function toggle(): void {
    if (!Ctor) return;
    if (listening.value && rec) {
      rec.stop();
      listening.value = false;
      return;
    }
    rec = new Ctor();
    rec.lang = 'zh-CN';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (ev) => {
      const last = ev.results[ev.results.length - 1]?.[0]?.transcript ?? '';
      if (last.trim()) onText(last.trim());
    };
    rec.onend = () => { listening.value = false; };
    rec.onerror = () => { listening.value = false; };
    listening.value = true;
    rec.start();
  }

  return { supported, listening, toggle };
}
