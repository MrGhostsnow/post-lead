/**
 * Forced tool use (tool_choice "tool" or "any") is rejected with a 400 by the
 * newer Sonnet, Opus and Fable models; Haiku still accepts it. On the others
 * the call goes out with "auto" and the prompt says the tool is mandatory.
 */
export function toolChoiceFor(model: string, tool: string): { type: "tool"; name: string } | { type: "auto" } {
  return /haiku/i.test(model) ? { type: "tool", name: tool } : { type: "auto" };
}

/** The sentence added to the system prompt when the tool cannot be forced. */
export function mustCallTool(tool: string): string {
  return `Responda sempre e somente chamando a ferramenta ${tool}, uma única vez. Não escreva texto fora dela.`;
}

/** System prompt with the mandatory-tool sentence when the model needs it. */
export function systemFor(model: string, tool: string, system: string): string {
  return /haiku/i.test(model) ? system : `${system}\n\n${mustCallTool(tool)}`;
}
