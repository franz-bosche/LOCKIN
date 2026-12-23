import Markdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { fixMath } from "@/lib/ai/text";

const remark = [remarkGfm, remarkMath];
const remarkLine = [remarkMath];
const rehype = [rehypeKatex];

/** Testo scritto dall'AI: niente HTML, niente immagini e niente link, che potrebbero portare fuori dati. */
export function Reading({ text }: { text: string }) {
  return (
    <div className="reading max-w-[68ch]">
      <Markdown remarkPlugins={remark} rehypePlugins={rehype} disallowedElements={["img", "a"]} unwrapDisallowed>
        {fixMath(text)}
      </Markdown>
    </div>
  );
}

const BLOCKS = ["img", "a", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "hr", "table", "p"];

/** Una frase breve, come una domanda o una carta: solo formule, grassetto e corsivo, senza paragrafi. */
export function Line({ text }: { text: string }) {
  return (
    <Markdown remarkPlugins={remarkLine} rehypePlugins={rehype} disallowedElements={BLOCKS} unwrapDisallowed>
      {fixMath(text)}
    </Markdown>
  );
}
