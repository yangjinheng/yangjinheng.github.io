const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export class Tts {
  constructor() {
    this.synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
    this.voice = null;
    this.rate = 0.9;
    this.generation = 0;
    this.pending = null;
    this.voicesReady = false;
    this.prepareVoices();
  }

  prepareVoices() {
    if (!this.synth) return;
    const pick = () => {
      const voices = this.synth.getVoices?.() ?? [];
      if (!voices.length) return;
      this.voice = voices.find((voice) => /^en[-_]US/i.test(voice.lang))
        ?? voices.find((voice) => /^en/i.test(voice.lang))
        ?? null;
      this.voicesReady = true;
    };
    pick();
    if (!this.voicesReady) {
      this.synth.addEventListener?.('voiceschanged', pick, { once: true });
      setTimeout(pick, 400);
      setTimeout(pick, 1200);
    }
  }

  setRate(rate) {
    this.rate = clamp(Number(rate) || 0.9, 0.5, 1.5);
  }

  stop() {
    this.generation += 1;
    try {
      this.synth?.cancel();
    } catch {
      // Ignore.
    }
    if (this.pending) {
      const resolve = this.pending;
      this.pending = null;
      resolve(false);
    }
  }

  speak(text) {
    if (!this.synth || !text || typeof SpeechSynthesisUtterance === 'undefined') {
      return Promise.resolve(false);
    }
    this.stop();
    const generation = this.generation;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        if (this.pending === finish) this.pending = null;
        clearTimeout(timer);
        resolve(ok);
      };
      this.pending = finish;

      const utterance = new SpeechSynthesisUtterance(String(text));
      utterance.lang = 'en-US';
      utterance.rate = this.rate;
      if (this.voice) utterance.voice = this.voice;
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);

      const words = String(text).split(/\s+/).filter(Boolean).length;
      const timer = setTimeout(
        () => finish(false),
        clamp(5000 + words * 700, 5000, 60000),
      );

      try {
        this.synth.resume?.();
        this.synth.speak(utterance);
      } catch {
        finish(false);
      }

      if (generation !== this.generation) finish(false);
    });
  }

  async playSequence(blocks, { onStart, onComplete, isCancelled } = {}) {
    for (let index = 0; index < blocks.length; index += 1) {
      if (isCancelled?.()) return false;
      onStart?.(index);
      const ok = await this.speak(blocks[index]);
      if (!ok || isCancelled?.()) return false;
    }
    onComplete?.();
    return true;
  }
}

export class Asr {
  static get supported() {
    return typeof window !== 'undefined'
      && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  constructor() {
    this.recognition = null;
    this.listening = false;
  }

  init() {
    return Promise.resolve(Asr.supported);
  }

  start({ onResult, onError, onEnd } = {}) {
    if (!Asr.supported) return false;
    this.cancel();
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new Recognition();
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    let finalText = '';
    let ended = false;

    recognition.onresult = (event) => {
      let interim = '';
      let sawFinal = false;
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result[0]?.transcript ?? '';
        if (result.isFinal) {
          finalText += `${transcript} `;
          sawFinal = true;
        } else {
          interim += transcript;
        }
      }
      const text = `${finalText}${interim}`.trim();
      onResult?.(text, sawFinal && !interim);
    };

    recognition.onerror = (event) => {
      this.listening = false;
      onError?.(event.error || 'unknown');
    };

    recognition.onend = () => {
      this.listening = false;
      if (ended) return;
      ended = true;
      onEnd?.();
    };

    try {
      recognition.start();
      this.recognition = recognition;
      this.listening = true;
      return true;
    } catch {
      this.listening = false;
      return false;
    }
  }

  stop() {
    try {
      this.recognition?.stop();
    } catch {
      // Ignore.
    }
    this.listening = false;
  }

  cancel() {
    try {
      this.recognition?.abort();
    } catch {
      // Ignore.
    }
    this.recognition = null;
    this.listening = false;
  }

  dispose() {
    this.cancel();
  }
}

export function asrErrorLabel(code) {
  switch (code) {
    case 'not-allowed':
    case 'permission-denied':
      return '麦克风权限被拒绝，请在浏览器设置中允许。';
    case 'no-speech':
      return '没有听清，再试一次。';
    case 'audio-capture':
      return '无法访问麦克风，请检查设备。';
    case 'network':
      return '语音识别需要网络，请检查连接。';
    case 'service-not-allowed':
      return '当前浏览器或系统不支持语音识别。';
    case 'aborted':
      return '识别已取消。';
    default:
      return '语音识别失败，请再试一次。';
  }
}
