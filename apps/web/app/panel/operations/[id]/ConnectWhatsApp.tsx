"use client";

import type { ConnectResult } from "@post-lead/services";
import { useEffect, useRef, useState } from "react";
import { connectWhatsAppAction } from "./connectActions";

type FacebookSdk = {
  init(options: Record<string, unknown>): void;
  login(callback: (response: { authResponse?: { code?: string } | null }) => void, options: Record<string, unknown>): void;
};

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

/** v5 sends messaging_account_ids (the WhatsApp Business Account); older versions sent waba_id. */
type SessionInfo = {
  waba_id?: string;
  messaging_account_ids?: string[];
  phone_number_id?: string;
  is_on_biz_app?: boolean;
  current_step?: string;
  error_message?: string;
};
const accountOf = (info: SessionInfo | null) => info?.messaging_account_ids?.[0] ?? info?.waba_id ?? "";

const STEP_LABEL: Record<string, string> = {
  token: "Autorização da Meta",
  webhooks: "Mensagens chegando no Post Lead",
  number: "Número",
  register: "Registro do número na API",
  saved: "Conexão salva",
  smb_app_state_sync: "Contatos do WhatsApp Business",
  history: "Histórico de 180 dias",
  templates: "Modelos de mensagem na conta do cliente",
};

/** Loads Meta's JS SDK once. */
function loadSdk(appId: string, version: string) {
  if (document.getElementById("facebook-jssdk")) return;
  window.fbAsyncInit = () => window.FB?.init({ appId, autoLogAppEvents: true, xfbml: false, version });
  const script = document.createElement("script");
  script.id = "facebook-jssdk";
  script.src = "https://connect.facebook.net/pt_BR/sdk.js";
  script.async = true;
  script.defer = true;
  script.crossOrigin = "anonymous";
  document.body.appendChild(script);
}

export function ConnectWhatsApp(props: { operationId: string; appId: string; configId: string; apiVersion: string; connected: boolean }) {
  const session = useRef<SessionInfo | null>(null);
  const [state, setState] = useState<
    { status: "idle" } | { status: "working" } | { status: "cancelled"; detail?: string } | { status: "done"; result: ConnectResult }
  >({ status: "idle" });

  useEffect(() => {
    loadSdk(props.appId, props.apiVersion);
    // Embedded Signup reports the chosen account through postMessage.
    const onMessage = (event: MessageEvent) => {
      if (!event.origin.endsWith("facebook.com")) return;
      try {
        const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (data?.type !== "WA_EMBEDDED_SIGNUP") return;
        if (String(data.event).startsWith("FINISH")) session.current = data.data ?? {};
        else if (data.event === "CANCEL") setState({ status: "cancelled", detail: data.data?.current_step });
        else if (data.event === "ERROR") setState({ status: "cancelled", detail: data.data?.error_message });
      } catch {
        // Other messages from facebook.com are not JSON; ignore them.
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [props.appId, props.apiVersion]);

  async function finish(code: string) {
    // The session event can arrive just after the login callback.
    for (let i = 0; i < 20 && !accountOf(session.current); i++) await new Promise((r) => setTimeout(r, 250));
    const info = session.current ?? {};
    const result = await connectWhatsAppAction(props.operationId, {
      code,
      wabaId: accountOf(info),
      ...(info.phone_number_id ? { phoneNumberId: info.phone_number_id } : {}),
    });
    setState({ status: "done", result });
  }

  /** businessApp: offer connecting a number that stays in the WhatsApp Business app (coexistence). */
  function launch(businessApp: boolean) {
    if (!window.FB) {
      setState({ status: "cancelled", detail: "O SDK da Meta ainda não carregou. Tente de novo em alguns segundos." });
      return;
    }
    session.current = null;
    setState({ status: "working" });
    // The SDK refuses async callbacks, so the work happens in finish().
    window.FB.login(
      (response) => {
        const code = response.authResponse?.code;
        if (code) void finish(code);
        else setState((s) => (s.status === "cancelled" ? s : { status: "cancelled" }));
      },
      {
        config_id: props.configId,
        response_type: "code",
        override_default_response_type: true,
        // Embedded Signup v5: WhatsApp Business app onboarding is on by default.
        extras: businessApp
          ? { version: "v5" }
          : { version: "v5", features: [{ name: "whatsapp_business_app_onboarding", enabled: false }] },
      },
    );
  }

  return (
    <div className="stack">
      <div>
        <button className="button primary" onClick={() => launch(true)} disabled={state.status === "working"}>
          {state.status === "working" ? "Conectando…" : props.connected ? "Reconectar WhatsApp" : "Conectar WhatsApp"}
        </button>
      </div>
      <p className="small">
        Abre o cadastro da Meta. Se o número já usa o WhatsApp Business no celular, ele continua funcionando no app: o
        cliente confirma no próprio app, escaneando um QR code. Contatos e histórico só podem ser importados nas primeiras 24
        horas.
      </p>
      <p className="small">
        Número sem WhatsApp no celular?{" "}
        <button type="button" className="linklike" onClick={() => launch(false)} disabled={state.status === "working"}>
          Conectar só pela API
        </button>{" "}
        (confirma por SMS; o número deixa de funcionar no app).
      </p>
      {state.status === "cancelled" && (
        <p className="error">Conexão não concluída{state.detail ? `: ${state.detail}` : "."}</p>
      )}
      {state.status === "done" && (
        <div className="stack">
          {state.result.ok ? (
            <p className="notice">
              Conectado: {state.result.displayPhone ?? state.result.phoneNumberId}
              {state.result.coexistence ? " (continua no app WhatsApp Business)" : ""}.
            </p>
          ) : (
            <p className="error">{state.result.message}</p>
          )}
          <ul className="list small">
            {state.result.steps.map((s) => (
              <li key={s.step}>
                {s.ok ? "✓" : "✗"} {STEP_LABEL[s.step] ?? s.step}
                {s.detail ? ` — ${s.detail}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
