export const PROVIDERS = {
  openrouter: { name: "OpenRouter", model: "openrouter/free", keyUrl: "https://openrouter.ai/settings/keys" },
  openai: { name: "ChatGPT (OpenAI)", model: "gpt-5.4-mini", keyUrl: "https://platform.openai.com/api-keys" },
  anthropic: { name: "Claude (Anthropic)", model: "claude-sonnet-5-6", keyUrl: "https://platform.claude.com/settings/keys" },
  google: {
    name: "Gemini (Google)",
    // Non "gemini-flash-latest": porta al modello più nuovo, spesso sovraccarico sul piano gratuito.
    model: "gemini-3.5-flash",
    fallbacks: ["gemini-3.5-flash-lite", "gemini-flash-lite-latest"],
    keyUrl: "https://aistudio.google.com/apikey",
  },
} as const;

export type Provider = keyof typeof PROVIDERS;
/** Di chi è la chiave, dai primi caratteri. */
export function guessProvider(apiKey: string): Provider | undefined {
  const key = apiKey.trim();
  if (/^(AIza|AQ\.)/.test(key)) return "google";
  if (key.startsWith("sk-ant-")) return "anthropic";
  if (key.startsWith("sk-or-")) return "openrouter";
  if (key.startsWith("sk-")) return "openai";
}

export const isProvider = (v: string): v is Provider => Object.hasOwn(PROVIDERS, v);
