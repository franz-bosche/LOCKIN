import Markdown from "react-markdown";

/** Testo scritto dall'AI: niente HTML, niente immagini e niente link, che potrebbero portare fuori dati. */
export function Reading({ text }: { text: string }) {
  return (
    <div className="reading max-w-[68ch]">
      <Markdown disallowedElements={["img", "a"]} unwrapDisallowed>
        {text}
      </Markdown>
    </div>
  );
}
