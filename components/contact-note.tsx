'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CustomerContactHistory } from './customer-contact-history';
import { Mic, Square } from 'lucide-react';


type Recognition = {
  lang: string;
  continuous: boolean;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

const errors: Record<string, string> = {
  'not-allowed': 'Microphone access was blocked. Allow it in your browser settings to try again.',
  'service-not-allowed': 'Your browser blocked its speech recognition service.',
  'audio-capture': 'No working microphone was found. Check your device settings.',
  'no-speech': 'No speech was heard. Try again and speak close to the microphone.',
  'network': 'Voice typing could not reach the speech service. Check your internet connection.',
  'language-not-supported': 'This browser does not support English (India) voice typing.',
};

type DictationState = 'idle' | 'starting' | 'listening' | 'finishing';

export function ContactNote({ initial, onActiveChange, customerId }: {
  initial?: string; customerId?: string; onActiveChange: (active: boolean) => void;
}) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const session = useRef<Recognition | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [length, setLength] = useState(initial?.length ?? 0);
  const [state, setState] = useState<DictationState>('idle');
  const [feedback, setFeedback] = useState<{ message: string; fallback?: boolean }>();

  useEffect(() => () => {
    const active = session.current;
    session.current = null;
    clearTimeout(timer.current);
    active?.abort();
  }, []);

  function finish(message?: string, fallback = false, abort = false) {
    const active = session.current;
    session.current = null;
    clearTimeout(timer.current);
    if (abort) active?.abort();
    setState('idle');
    onActiveChange(false);
    setFeedback(message ? { message, fallback } : undefined);
  }

  function stop() {
    clearTimeout(timer.current);
    setState('finishing');
    try { session.current?.stop(); }
    catch { finish('Could not finish dictating. Try again or type your note.', true, true); }
  }

  function start() {
    if (session.current) return;
    const browser = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const SpeechRecognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!SpeechRecognition || !window.isSecureContext) {
      setFeedback({ message: 'In-app dictation is unavailable in this browser or on this address.', fallback: true });
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      session.current = recognition;
      let transcript = '';
      function addTranscript() {
        const note = field.current;
        if (!note || !transcript) return '';
        const separator = note.value.trim() && !/\s$/.test(note.value) ? '\n' : '';
        const addition = transcript;
        if (addition) { note.value += separator + addition; setLength(note.value.length); }
        return addition;
      }
      recognition.lang = 'en-IN';
      recognition.continuous = true;
      recognition.onstart = () => {
        if (session.current !== recognition) return;
        setState('listening');
        timer.current = setTimeout(stop, 30_000);
      };
      recognition.onresult = ({ results }) => {
        if (session.current !== recognition) return;
        transcript = Array.from(results).filter(result => result.isFinal)
          .map(result => result[0].transcript.trim()).filter(Boolean).join(' ');
      };
      recognition.onerror = ({ error }) => {
        if (session.current !== recognition) return;
        const message = errors[error] ?? 'Voice typing stopped unexpectedly.';
        const addition = error === 'network' ? addTranscript() : '';
        finish(addition ? message + ' The words already recognized were added. Review them before saving.' : message, true);
      };
      recognition.onend = () => {
        if (session.current !== recognition) return;
        if (!transcript) { finish(errors['no-speech'], true); return; }
        const addition = addTranscript();
        finish(addition === transcript ? 'Text added. Review it before saving.' :
          'Review the note before saving.');
      };
      setFeedback(undefined);
      onActiveChange(true);
      setState('starting');
      recognition.start();
    } catch {
      finish('Could not start the microphone. Check your browser settings or use keyboard dictation.', true, true);
    }
  }

  return <div className="field wide">
    <label htmlFor={id}>Phone contact note</label>
    <textarea ref={field} id={id} name="contactNote" rows={4} defaultValue={initial} onChange={event => setLength(event.target.value.length)} aria-describedby={id + '-limit'} />
    <small className="hint" id={id + '-limit'}>{length.toLocaleString('en-IN')} characters · Google contact size is checked when syncing</small>
    {customerId && <CustomerContactHistory key={customerId} customerId={customerId} manual={field.current?.value ?? initial ?? ''} />}
    <div className="title-actions contact-note-actions">
      {state === 'idle' ? <button type="button" className="btn secondary compact" onClick={start}><Mic size={16} aria-hidden="true" />Dictate note</button> :
        <>
          <button type="button" className="btn secondary compact" onClick={stop} disabled={state !== 'listening'}><Square size={15} aria-hidden="true" />Stop dictation</button>
          <button type="button" className="text-button" onClick={() => finish('Dictation cancelled.', false, true)}>Cancel dictation</button>
        </>}
    </div>
    <div role="status" className="hint contact-note-status">
      {state === 'starting' ? 'Starting microphone…' : state === 'listening' ? 'Listening… Speak in English.' :
        state === 'finishing' ? 'Finishing dictation…' : feedback?.message}
      {feedback?.fallback && <p>Tap your phone keyboard’s microphone, or click the note and press Windows + H on a PC. You can also type.</p>}
    </div>
  </div>;
}
