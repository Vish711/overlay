// Voice mode: reads the room out loud.
//
// This is for people who want the app to talk without running a screen reader.
// Anyone already using VoiceOver or NVDA hears the live regions instead, so
// voice mode starts off and is turned on by the button in the header.
//
// The browser's speech queue does the ordering. We only cap how much can pile
// up, so a busy room does not leave the voice minutes behind the screen.

const MAX_WAITING = 6;

export interface Voice {
  // True when the browser can speak at all. The button says so when it cannot.
  supported(): boolean;
  isOn(): boolean;
  setOn(on: boolean): void;
  // Speaks a line, if voice mode is on. Silent in a background tab.
  say(text: string): void;
  stop(): void;
}

export function createVoice(onChange: (on: boolean) => void): Voice {
  const canSpeak = typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && typeof SpeechSynthesisUtterance === 'function';
  let on = false;
  let waiting = 0;

  function stop(): void {
    waiting = 0;
    if (canSpeak) window.speechSynthesis.cancel();
  }

  return {
    supported: function () { return canSpeak; },
    isOn: function () { return on; },
    setOn: function (next: boolean) {
      if (!canSpeak) return;
      on = next;
      if (!on) stop();
      onChange(on);
    },
    say: function (text: string) {
      if (!on || !canSpeak || !text) return;
      // A tab nobody is looking at should not talk.
      if (typeof document !== 'undefined' && document.hidden) return;
      // Drop lines rather than fall behind the room.
      if (waiting >= MAX_WAITING) return;
      waiting += 1;
      const said = new SpeechSynthesisUtterance(text);
      said.onend = function () { waiting = Math.max(0, waiting - 1); };
      said.onerror = function () { waiting = Math.max(0, waiting - 1); };
      window.speechSynthesis.speak(said);
    },
    stop: stop
  };
}
