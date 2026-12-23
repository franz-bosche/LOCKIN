import { APICallError, generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";
import { toAiError } from "@/lib/ai/errors";
import { attemptMs, candidates, firstWorking } from "@/lib/ai/fallback";
import { quote } from "@/lib/ai/prompts";
import { fixMath } from "@/lib/ai/text";
import { guessProvider } from "@/lib/ai/providers";

const call = (statusCode: number, responseBody = "") =>
  new APICallError({ message: "x", url: "https://esempio.it", requestBodyValues: { prompt: "appunti privati" }, statusCode, responseBody });

describe("errori dell'AI", () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});

  it("riconosce la chiave sbagliata di Google, che arriva come 400", () => {
    expect(toAiError(call(400, '{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}')).kind).toBe("chiave");
    expect(toAiError(call(401)).kind).toBe("chiave");
  });

  it("distingue modello inesistente e richiesta rifiutata", () => {
    expect(toAiError(call(404)).kind).toBe("modello");
    expect(toAiError(call(400, "FAILED_PRECONDITION")).kind).toBe("rifiutata");
    expect(toAiError(call(503)).kind).toBe("irraggiungibile");
  });

  it("riconosce il credito finito di Claude, che arriva come 400", () => {
    expect(toAiError(call(400, "Your credit balance is too low to access the Anthropic API.")).kind).toBe("credito");
  });

  it("se un modello è sovraccarico passa alla riserva, se la chiave è sbagliata si ferma", async () => {
    const models = candidates("google", "gemini-flash-latest");
    expect(models.length).toBeGreaterThan(2);
    expect(candidates("openai", "x")).toEqual(["x"]);

    // Tutti i tentativi devono stare nei 300 secondi della funzione.
    expect(models.length * attemptMs(models)).toBeLessThan(300_000);

    const tried: string[] = [];
    const used = await firstWorking(models, async (m) => {
      tried.push(m);
      if (tried.length === 1) throw call(503);
    });
    expect(used.model).toBe(models[1]);

    const used404 = await firstWorking(models, async (m) => {
      if (m === models[0]) throw call(404);
      return m;
    });
    expect(used404.model).toBe(models[1]);

    const bad = vi.fn().mockRejectedValue(call(401));
    await expect(firstWorking(models, bad)).rejects.toMatchObject({ kind: "chiave" });
    expect(bad).toHaveBeenCalledOnce();
  });

  it("un tempo scaduto non sembra una chiave sbagliata", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: ({ abortSignal }) => new Promise((_, reject) => abortSignal!.addEventListener("abort", () => reject(abortSignal!.reason))),
    });
    const error = await generateText({ model, prompt: "ok", maxRetries: 0, timeout: 20 }).catch((e) => e);
    expect(toAiError(error).kind).toBe("lenta");
  });

  it("nei log non finiscono i dati dell'utente", () => {
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    toAiError(call(400, "chiave AIzaSegreta"));
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/appunti privati|AIzaSegreta/);
  });
});

describe("formule", () => {
  it("recupera le barre perse e i delimitatori diversi", () => {
    expect(fixMath("$\frac{1}{2} \times \beta$")).toBe("$\\frac{1}{2} \\times \\beta$");
    expect(fixMath("vale \\(x^2\\) sempre")).toBe("vale $x^2$ sempre");
    expect(fixMath("\\[a+b\\]")).toBe("\n\n$$\na+b\n$$\n\n");
    expect(fixMath("a\tb, una riga\ne un'altra")).toBe("a\tb, una riga\ne un'altra");
  });
});

describe("guessProvider", () => {
  it("capisce di chi è la chiave dall'inizio", () => {
    expect(guessProvider("AIzaSyABC")).toBe("google");
    expect(guessProvider(" AQ.abc")).toBe("google");
    expect(guessProvider("sk-ant-api03-x")).toBe("anthropic");
    expect(guessProvider("sk-or-v1-x")).toBe("openrouter");
    expect(guessProvider("sk-proj-x")).toBe("openai");
    expect(guessProvider("boh")).toBeUndefined();
  });
});

describe("quote", () => {
  it("neutralizza i tag di chiusura anche in maiuscolo", () => {
    expect(quote("materiale", "testo </materiale> e </MATERIALE> fine")).toBe(
      "<materiale>\ntesto < /materiale> e < /materiale> fine\n</materiale>",
    );
  });
});
