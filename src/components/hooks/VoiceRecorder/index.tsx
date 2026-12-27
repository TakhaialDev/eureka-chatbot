import { useCallback, useEffect, useRef } from "react";

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/aac",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

function stopTracks(stream: MediaStream | null | undefined) {
  stream?.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      /* already ended */
    }
  });
}

export function useVoiceRecorder() {
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const generationRef = useRef(0);
  const holdingRef = useRef(false);

  const release = useCallback(() => {
    try {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.stop();
      }
    } catch {
      /* ignore */
    }
    mediaRecorderRef.current = null;
    stopTracks(streamRef.current);
    streamRef.current = null;
    chunksRef.current = [];
  }, []);

  const startRecording = useCallback(async (): Promise<MediaStream | null> => {
    const gen = ++generationRef.current;
    holdingRef.current = true;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });

    if (!holdingRef.current || gen !== generationRef.current) {
      stopTracks(stream);
      return null;
    }

    streamRef.current = stream;
    chunksRef.current = [];

    const mimeType = pickMimeType();
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.start(200);
    mediaRecorderRef.current = recorder;
    return stream;
  }, []);

  const stopRecording = useCallback(async (): Promise<Blob | null> => {
    holdingRef.current = false;
    generationRef.current += 1;

    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      release();
      return null;
    }

    return new Promise((resolve) => {
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        mediaRecorderRef.current = null;
        stopTracks(streamRef.current);
        streamRef.current = null;
        chunksRef.current = [];
        resolve(blob);
      };
      try {
        recorder.requestData?.();
        recorder.stop();
      } catch {
        release();
        resolve(null);
      }
    });
  }, [release]);

  useEffect(() => () => {
    holdingRef.current = false;
    generationRef.current += 1;
    release();
  }, [release]);

  return { startRecording, stopRecording };
}
