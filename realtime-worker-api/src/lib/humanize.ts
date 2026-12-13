const DASH = /[\u2013\u2014]/;
const DASH_G = /[\u2013\u2014]/g;

/** Em/en dashes read as machine-written on the candidate's screen. Ranges
 *  between digits become a hyphen; every other dash becomes a comma.
 *
 *  Streamed tokens often split "300", "–", "500" into separate chunks, so the
 *  stripper remembers the last emitted character and holds a trailing dash
 *  (plus the spaces around it) until the next chunk shows what follows. */
export function createDashStripper(): {
  push(chunk: string): string;
  flush(): string;
} {
  let lastEmitted = "";
  let held = "";

  return {
    push(chunk: string): string {
      const text = held + chunk;
      held = "";
      let out = "";
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (!DASH.test(c)) {
          out += c;
          continue;
        }
        let j = i + 1;
        while (j < text.length && text[j] === " ") j++;
        if (j === text.length) {
          const spaces = out.match(/ +$/)?.[0] ?? "";
          out = out.slice(0, out.length - spaces.length);
          held = spaces + text.slice(i);
          break;
        }
        out = out.replace(/ +$/, "");
        const before = (out || lastEmitted).slice(-1);
        if (/\d/.test(before) && /\d/.test(text[j])) {
          out += "-";
        } else if (before === ",") {
          out += " ";
        } else if (before && !/[\s(]/.test(before)) {
          out += ", ";
        }
        i = j - 1;
      }
      if (!held) {
        const spaces = out.match(/ +$/)?.[0] ?? "";
        if (spaces) {
          held = spaces;
          out = out.slice(0, out.length - spaces.length);
        }
      }
      if (out) lastEmitted = out;
      return out;
    },
    flush(): string {
      const rest = held.replace(DASH_G, "").replace(/ +$/, "");
      held = "";
      return rest;
    },
  };
}
