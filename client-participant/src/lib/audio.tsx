import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export type AudioStatus = 'paused' | 'playing' | 'muted';
export type SfxKind = 'click' | 'open' | 'success' | 'error' | 'step';

interface AudioContextValue {
  status: AudioStatus;
  togglePlayPause: () => void;
  toggleMute: () => void;
  playSfx: (kind: SfxKind) => void;
}

const STORAGE_KEY = 'ctf_builder_audio_status';
const AudioCtx = createContext<AudioContextValue | null>(null);

// Original 16-step D-Dorian playful sci-fi ambience pattern (freqs in Hz, 0 = rest)
const ARP_PATTERN = [
  293.66, 0, 440.0, 349.23,
  523.25, 0, 440.0, 329.63,
  349.23, 0, 523.25, 392.0,
  440.0, 0, 329.63, 293.66,
];

const PAD_PROGRESSION: Array<[number, number]> = [
  [146.83, 220.0], // D3 + A3
  [130.81, 196.0], // C3 + G3
  [116.54, 174.61], // Bb2 + F3
  [110.0, 164.81], // A2 + E3
];

export function AudioProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AudioStatus>(() => {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    // Never force unmuted playback before interaction; wait cleanly in paused unless user clicks or restores
    if (saved === 'muted') return 'muted';
    return 'paused';
  });

  const statusRef = useRef<AudioStatus>(status);
  statusRef.current = status;

  const ctxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const musicBusRef = useRef<GainNode | null>(null);
  const sfxBusRef = useRef<GainNode | null>(null);
  const timerRef = useRef<number | null>(null);
  const stepRef = useRef(0);

  const ensureEngine = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;

    if (!ctxRef.current) {
      const ac = new AudioCtor();
      const master = ac.createGain();
      master.gain.value = 0.85;
      master.connect(ac.destination);

      // Gentle low-pass filter keeps sci-fi tones warm and non-fatiguing
      const musicFilter = ac.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = 1150;
      musicFilter.Q.value = 0.7;

      const musicBus = ac.createGain();
      musicBus.gain.value = 0.0;
      musicBus.connect(musicFilter);
      musicFilter.connect(master);

      const sfxBus = ac.createGain();
      sfxBus.gain.value = 0.9;
      sfxBus.connect(master);

      ctxRef.current = ac;
      masterGainRef.current = master;
      musicBusRef.current = musicBus;
      sfxBusRef.current = sfxBus;
    }

    if (ctxRef.current.state === 'suspended') {
      void ctxRef.current.resume();
    }
    return ctxRef.current;
  }, []);

  const scheduleStep = useCallback(() => {
    const ac = ctxRef.current;
    const musicBus = musicBusRef.current;
    if (!ac || !musicBus || statusRef.current !== 'playing') return;

    const now = ac.currentTime;
    const step = stepRef.current;
    stepRef.current = (step + 1) % 32;

    // Plucked electronic marimba-style tone
    const freq = ARP_PATTERN[step % ARP_PATTERN.length] ?? 0;
    if (freq > 0) {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = step % 4 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.048, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

      osc.connect(g);
      g.connect(musicBus);
      osc.start(now);
      osc.stop(now + 0.32);
    }

    // Warm orbital pad chord change every 8 steps
    if (step % 8 === 0) {
      const chordIdx = Math.floor(step / 8) % PAD_PROGRESSION.length;
      const chord = PAD_PROGRESSION[chordIdx]!;
      for (const padFreq of chord) {
        const pad = ac.createOscillator();
        const pg = ac.createGain();
        pad.type = 'sine';
        pad.frequency.setValueAtTime(padFreq, now);

        pg.gain.setValueAtTime(0.0001, now);
        pg.gain.linearRampToValueAtTime(0.028, now + 0.45);
        pg.gain.linearRampToValueAtTime(0.02, now + 2.1);
        pg.gain.exponentialRampToValueAtTime(0.0001, now + 2.85);

        pad.connect(pg);
        pg.connect(musicBus);
        pad.start(now);
        pad.stop(now + 2.9);
      }
    }

    // Subtle sonar ping every 16 steps
    if (step === 0 || step === 16) {
      const ping = ac.createOscillator();
      const pg = ac.createGain();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(step === 0 ? 880 : 659.25, now);

      pg.gain.setValueAtTime(0.0001, now);
      pg.gain.linearRampToValueAtTime(0.016, now + 0.02);
      pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);

      ping.connect(pg);
      pg.connect(musicBus);
      ping.start(now);
      ping.stop(now + 0.6);
    }
  }, []);

  const stopLoop = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const ac = ctxRef.current;
    const musicBus = musicBusRef.current;
    if (ac && musicBus) {
      musicBus.gain.setTargetAtTime(0, ac.currentTime, 0.08);
    }
  }, []);

  const startLoop = useCallback(() => {
    const ac = ensureEngine();
    if (!ac || !musicBusRef.current || !masterGainRef.current) return;
    masterGainRef.current.gain.setTargetAtTime(0.85, ac.currentTime, 0.05);
    musicBusRef.current.gain.setTargetAtTime(1.0, ac.currentTime, 0.12);

    if (timerRef.current === null) {
      scheduleStep();
      timerRef.current = window.setInterval(scheduleStep, 340);
    }
  }, [ensureEngine, scheduleStep]);

  const applyStatus = useCallback(
    (next: AudioStatus) => {
      statusRef.current = next;
      setStatus(next);
      sessionStorage.setItem(STORAGE_KEY, next);

      if (next === 'playing') {
        startLoop();
      } else if (next === 'muted') {
        stopLoop();
        if (ctxRef.current && masterGainRef.current) {
          masterGainRef.current.gain.setTargetAtTime(0, ctxRef.current.currentTime, 0.04);
        }
      } else {
        stopLoop();
      }
    },
    [startLoop, stopLoop],
  );

  // Resume automatically on first gesture ONLY if the user left music playing earlier in this session
  useEffect(() => {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    if (saved !== 'playing') return;

    const unlock = () => {
      if (statusRef.current === 'paused') {
        applyStatus('playing');
      }
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };

    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [applyStatus]);

  const playSfx = useCallback(
    (kind: SfxKind) => {
      if (statusRef.current !== 'playing') return;
      const ac = ensureEngine();
      const sfxBus = sfxBusRef.current;
      if (!ac || !sfxBus) return;

      const now = ac.currentTime;
      const tone = (freqStart: number, freqEnd: number, dur: number, gain: number, type: OscillatorType = 'triangle', delay = 0) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freqStart, now + delay);
        if (freqEnd !== freqStart) {
          osc.frequency.exponentialRampToValueAtTime(freqEnd, now + delay + dur);
        }
        g.gain.setValueAtTime(0.0001, now + delay);
        g.gain.linearRampToValueAtTime(gain, now + delay + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
        osc.connect(g);
        g.connect(sfxBus);
        osc.start(now + delay);
        osc.stop(now + delay + dur + 0.02);
      };

      if (kind === 'click') {
        tone(560, 390, 0.045, 0.032, 'triangle');
      } else if (kind === 'step') {
        tone(440, 620, 0.075, 0.036, 'sine');
      } else if (kind === 'open') {
        tone(440, 660, 0.09, 0.04, 'sine');
      } else if (kind === 'success') {
        tone(587.33, 587.33, 0.12, 0.055, 'triangle', 0);
        tone(739.99, 739.99, 0.13, 0.055, 'triangle', 0.07);
        tone(880.0, 880.0, 0.22, 0.06, 'sine', 0.14);
      } else if (kind === 'error') {
        tone(220, 175, 0.11, 0.045, 'sine', 0);
        tone(175, 140, 0.14, 0.04, 'sine', 0.08);
      }
    },
    [ensureEngine],
  );

  // Subtle global tactile click sound for interactive console controls
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (statusRef.current !== 'playing') return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-audio-control="true"]')) return;
      if (target.closest('button, a[href], select')) {
        playSfx('click');
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [playSfx]);

  useEffect(() => {
    return () => {
      stopLoop();
      void ctxRef.current?.close().catch(() => {});
    };
  }, [stopLoop]);

  const togglePlayPause = useCallback(() => {
    if (statusRef.current === 'playing') {
      applyStatus('paused');
    } else {
      applyStatus('playing');
    }
  }, [applyStatus]);

  const toggleMute = useCallback(() => {
    if (statusRef.current === 'muted') {
      applyStatus('playing');
    } else {
      applyStatus('muted');
    }
  }, [applyStatus]);

  return (
    <AudioCtx.Provider value={{ status, togglePlayPause, toggleMute, playSfx }}>
      {children}
    </AudioCtx.Provider>
  );
}

export function useAudio() {
  const ctx = useContext(AudioCtx);
  if (!ctx) throw new Error('useAudio must be used inside AudioProvider');
  return ctx;
}
