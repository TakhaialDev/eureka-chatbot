"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";

/** Longer than this is a hold; shorter is a tap. */
const HOLD_MS = 300;
/** Keep recording briefly after the finger lifts, so the last syllable is not cut. */
const TAIL_MS = 250;

interface Options {
  /** True while the app is recording. */
  recording: boolean;
  /** Refuse to start a new recording. One in progress can always be stopped. */
  blocked?: boolean;
  /** Open the microphone. Resolves to false if it could not. */
  start: () => Promise<boolean>;
  /** Stop recording. Sends the voice note, or throws it away when `send` is false. */
  finish: (send: boolean) => unknown;
}

/**
 * One button, two ways to record a voice note:
 *   tap   start recording; tap again to stop and send
 *   hold  record while held; let go to stop and send
 * Recording starts on the way down, so the first word is never lost, and the
 * way up decides which of the two it was.
 */
export function useTapOrHold({ recording, blocked = false, start, finish }: Options) {
  const [held, setHeld] = useState(false);
  const live = useRef({ blocked, start, finish });
  const at = useRef(0);
  const on = useRef(false);
  const opening = useRef(false);
  const ending = useRef(false);
  const dropped = useRef(false); // a hold that ended before the microphone had opened
  const tail = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => { live.current = { blocked, start, finish }; });
  useEffect(() => () => clearTimeout(tail.current), []);
  // The app can stop a recording by itself, for example when the page is hidden.
  useEffect(() => { if (!recording && !opening.current) on.current = false; }, [recording]);

  const end = async (send: boolean) => {
    if (ending.current || !on.current) return;
    on.current = false;
    ending.current = true;
    try { await live.current.finish(send); } finally { ending.current = false; }
  };

  const down = async () => {
    if (opening.current || ending.current || held) return;
    if (on.current) {
      clearTimeout(tail.current);
      void end(true);
      return;
    }
    if (live.current.blocked) return;
    at.current = performance.now();
    dropped.current = false;
    opening.current = true;
    setHeld(true);
    let ok = false;
    try { ok = await live.current.start(); } finally { opening.current = false; }
    if (!ok) { setHeld(false); return; }
    on.current = true;
    if (dropped.current) void end(false);
  };

  // The finger may slide off the button, so the way up is heard everywhere.
  useEffect(() => {
    if (!held) return;
    const up = () => {
      setHeld(false);
      if (performance.now() - at.current < HOLD_MS) return; // a tap: keep recording
      if (opening.current) dropped.current = true;
      else tail.current = setTimeout(() => void end(true), TAIL_MS);
    };
    const onKeyUp = (e: globalThis.KeyboardEvent) => { if (e.key === " " || e.key === "Enter") up(); };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
      window.removeEventListener("keyup", onKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held]);

  const isKey = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";
  const bind = {
    onPointerDown: (e: PointerEvent) => { if (e.button === 0) { e.preventDefault(); void down(); } },
    onKeyDown: (e: KeyboardEvent) => { if (isKey(e)) { e.preventDefault(); if (!e.repeat) void down(); } },
    onKeyUp: (e: KeyboardEvent) => { if (isKey(e)) e.preventDefault(); },
    // Voice control and switch access send a bare click, with no pointer behind it.
    onClick: (e: MouseEvent) => { e.preventDefault(); if (e.detail === 0) { void down(); setHeld(false); } },
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    style: { touchAction: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" } as const,
  };
  return { held, bind };
}
