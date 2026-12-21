/**
 * Audio transcription for the attendance review: downloads a WhatsApp voice
 * note and sends it to an OpenAI-compatible /audio/transcriptions endpoint.
 * The provider is configuration (base URL, model), not code.
 */

export class TranscriptionError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "TranscriptionError";
  }
}

export type Transcriber = {
  transcribe(input: { bytes: ArrayBuffer; mimeType: string }): Promise<string>;
};

const EXTENSION: Record<string, string> = {
  "audio/ogg": "ogg",
  "audio/opus": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/aac": "m4a",
  "audio/amr": "amr",
  "audio/wav": "wav",
  "audio/webm": "webm",
};

/** File extension the transcription API expects for a WhatsApp mime type ("audio/ogg; codecs=opus" → ogg). */
export function audioExtension(mimeType: string): string {
  return EXTENSION[mimeType.split(";")[0]!.trim().toLowerCase()] ?? "ogg";
}

export function createOpenAiTranscriber(options: {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}): Transcriber {
  const doFetch = options.fetchImpl ?? fetch;
  const base = (options.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
  return {
    async transcribe({ bytes, mimeType }) {
      const form = new FormData();
      form.append("file", new Blob([bytes], { type: mimeType.split(";")[0] }), `audio.${audioExtension(mimeType)}`);
      form.append("model", options.model ?? "gpt-4o-mini-transcribe");
      form.append("language", "pt");
      form.append("response_format", "json");
      const response = await doFetch(`${base}/audio/transcriptions`, {
        method: "POST",
        headers: { authorization: `Bearer ${options.apiKey}` },
        body: form,
      });
      const json = (await response.json().catch(() => null)) as { text?: string; error?: { message?: string } } | null;
      if (!response.ok) throw new TranscriptionError(json?.error?.message ?? `Transcription error ${response.status}`, response.status);
      return (json?.text ?? "").trim();
    },
  };
}

/**
 * Downloads a WhatsApp media file: first its short-lived URL, then the bytes,
 * both with the token of the account that received it.
 */
export async function downloadWhatsAppMedia(options: {
  mediaId: string;
  token: string;
  apiVersion: string;
  fetchImpl?: typeof fetch;
}): Promise<{ bytes: ArrayBuffer; mimeType: string }> {
  const doFetch = options.fetchImpl ?? fetch;
  const headers = { authorization: `Bearer ${options.token}` };
  const meta = await doFetch(`https://graph.facebook.com/${options.apiVersion}/${options.mediaId}`, { headers });
  const info = (await meta.json().catch(() => null)) as { url?: string; mime_type?: string; error?: { message?: string } } | null;
  if (!meta.ok || !info?.url) throw new TranscriptionError(info?.error?.message ?? `Media lookup failed (${meta.status})`, meta.status);
  const file = await doFetch(info.url, { headers });
  if (!file.ok) throw new TranscriptionError(`Media download failed (${file.status})`, file.status);
  return { bytes: await file.arrayBuffer(), mimeType: info.mime_type ?? file.headers.get("content-type") ?? "audio/ogg" };
}
