import { describe, expect, it } from "vitest";
import { audioExtension, createOpenAiTranscriber, downloadWhatsAppMedia, TranscriptionError } from "../src/transcription";

describe("transcription", () => {
  it("maps WhatsApp voice notes to a file the API accepts", () => {
    expect(audioExtension("audio/ogg; codecs=opus")).toBe("ogg");
    expect(audioExtension("audio/mpeg")).toBe("mp3");
    expect(audioExtension("application/unknown")).toBe("ogg");
  });

  it("downloads the media with the account token, then transcribes in Portuguese", async () => {
    const calls: { url: string; auth?: string; form?: FormData }[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.authorization;
      calls.push({ url, auth, form: init?.body instanceof FormData ? init.body : undefined });
      if (url.endsWith("/MEDIA1")) return new Response(JSON.stringify({ url: "https://lookaside.example/file", mime_type: "audio/ogg; codecs=opus" }));
      if (url === "https://lookaside.example/file") return new Response(new Uint8Array([1, 2, 3]));
      if (url.endsWith("/audio/transcriptions")) return new Response(JSON.stringify({ text: " Bom dia, Maria! " }));
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const media = await downloadWhatsAppMedia({ mediaId: "MEDIA1", token: "tok", apiVersion: "v25.0", fetchImpl: fake });
    expect(media.mimeType).toBe("audio/ogg; codecs=opus");
    expect(calls.slice(0, 2).every((c) => c.auth === "Bearer tok")).toBe(true);

    const text = await createOpenAiTranscriber({ apiKey: "sk", fetchImpl: fake }).transcribe(media);
    expect(text).toBe("Bom dia, Maria!");
    const form = calls.at(-1)!.form!;
    expect(form.get("model")).toBe("gpt-4o-mini-transcribe");
    expect(form.get("language")).toBe("pt");
    expect((form.get("file") as File).name).toBe("audio.ogg");
  });

  it("reports provider errors", async () => {
    const fail = (async () => new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 })) as typeof fetch;
    await expect(createOpenAiTranscriber({ apiKey: "x", fetchImpl: fail }).transcribe({ bytes: new ArrayBuffer(1), mimeType: "audio/ogg" })).rejects.toBeInstanceOf(TranscriptionError);
  });
});
