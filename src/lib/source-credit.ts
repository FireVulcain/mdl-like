/**
 * The credit line the sites put at the end of their texts —
 * "(Source: Chinese = MGTV || Translation = MyDramaList)" under an MDL
 * synopsis, "(Source: Netflix)" under an episode summary — taken out. Shown
 * as it came, it read as the last sentence of the story, in the same type.
 * Brackets or parentheses, anywhere in the text, and a bare "Source: …"
 * line at the end. "Source material: a novel" and the like are left alone:
 * the word must be followed by its colon.
 */
export function stripSourceCredit(text: string): string;
export function stripSourceCredit(text: string | null | undefined): string | null | undefined;
export function stripSourceCredit(text: string | null | undefined): string | null | undefined {
    if (!text) return text;
    return text
        .replace(/\s*[([]\s*Source\s*:[^)\]]*[)\]]/gi, "")
        .replace(/\n\s*Source\s*:[^\n]*\s*$/i, "")
        .trim();
}
