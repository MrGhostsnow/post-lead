import type { LastMessage } from "@/lib/panelData";
import { formatDateTime } from "../../ui";

const WHO: Record<LastMessage["sender"], string> = { lead: "Lead", business_app: "Equipe", automation: "Automática" };
const MEDIA: Record<string, string> = {
  audio: "Áudio",
  voice: "Áudio",
  image: "Foto",
  video: "Vídeo",
  document: "Documento",
  sticker: "Figurinha",
  location: "Localização",
  template: "Modelo",
};

/** Who wrote last, when, and what: the start of the text, or the kind of media (audio with its transcript). */
export function LastMessageCell({ message }: { message: LastMessage | null }) {
  if (!message) return <span className="small">–</span>;
  const kind = MEDIA[message.type];
  const text = message.text?.replace(/\s+/g, " ").trim() || null;
  const isAudio = message.type === "audio" || message.type === "voice";
  return (
    <>
      <span className="small nowrap num">
        {WHO[message.sender]} · {formatDateTime(message.at)}
      </span>
      <span className="meta last-message-text" title={text ?? undefined}>
        {kind && <b>{kind}</b>}
        {kind && text ? ": " : ""}
        {text ? (isAudio ? `“${text}”` : text) : !kind ? "(sem texto)" : ""}
      </span>
    </>
  );
}
