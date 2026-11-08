// The engine's reasons, cut to what a single line needs: "Romance & Drama
// match your top genres" reads as "Romance & Drama" once it sits in a run
// under the title. The full sentences stay in the line's tooltip.
export function shortReason(reason: string): string {
    return reason
        .replace(/ match(?:es)? your top genres$/, "")
        .replace(/^Themes you love: /, "")
        .replace(/^Stars (.+) from shows you watched$/, "With $1")
        .replace(/^From (.+), whose work you've watched$/, "From $1")
        .replace(/^Recommended by MDL fans of /, "Fans of ");
}
