/**
 * The slips that stop a scene compiling, in words that say what to type.
 *
 * JavaScript describes these by the character it stopped at: "Invalid or
 * unexpected token" for a curly quote, "Private field '#ff0000' must be
 * declared in an enclosing class" for a colour. Each is common in a first
 * scene, so the code is looked at instead of the message, which also reads
 * the same in every browser.
 */

import { lineOf, opensRegex, skipGap, skipString } from './looks.js';

export interface Slip {
  line: number;
  message: string;
}

/** The first slip in a scene that did not compile, or null. */
export function findSlip(code: string, message: string): Slip | null {
  const at = (i: number, said: string): Slip => ({ line: lineOf(code, i), message: said });
  let last = -1;
  let open = 0;
  let i = 0;
  while (i < code.length) {
    const next = skipGap(code, i);
    if (next >= code.length) break;
    i = next;
    last = i;
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') {
      const end = skipString(code, i);
      if (code[end - 1] !== c || end === i + 1) return at(i, `the ${c} opened here is never closed.`);
      last = end - 1;
      i = end;
      continue;
    }
    if ('‘’“”'.includes(c)) {
      return at(i, `${c} is a curly quote, which code does not read. Type a straight one: '.`);
    }
    // A regular expression is left alone, and rarely in a scene.
    if (c === '/' && opensRegex(code, i)) return null;
    const rest = code.slice(i, i + 80);
    const hex = /^#[0-9a-f]{3,8}\b/i.exec(rest);
    if (hex) return at(i, `a hex colour goes in quotes: '${hex[0]}'.`);
    const word = /^[\p{ID_Continue}$.]+/u.exec(rest)?.[0];
    if (word === undefined) {
      if ('([{'.includes(c)) open++;
      else if (')]}'.includes(c) && --open < 0) return at(i, `this ${c} closes nothing. Take it out.`);
      i++;
      continue;
    }
    if (/^\d+(\.\d+){3}$/.test(word)) return at(i, `an address goes in quotes: '${word}'.`);
    if (/^0\d+$/.test(word)) return at(i, `a number has no zeros in front: ${Number(word)}, not ${word}.`);
    if (/^(?:const|let|var)$/.test(word)) {
      const dashed = /^\w+\s+([A-Za-z_$][\w$]*(?:-[\w$]+)+)\s*=/.exec(rest)?.[1];
      if (dashed !== undefined) {
        const joined = dashed.replace(/-+(\w)/g, (_, letter: string) => letter.toUpperCase());
        return at(i, `a name cannot have a - in it. Call it ${joined}.`);
      }
    }
    last = i + word.length - 1;
    i += word.length;
  }
  if (last >= 0 && ',+*=&|('.includes(code[last]) && /^(?:Unexpected|expected)/i.test(message)) {
    return at(last, `the scene stops after this ${code[last]} with nothing following it.`);
  }
  return null;
}
