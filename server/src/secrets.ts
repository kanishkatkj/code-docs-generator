export interface Hidden {
  file: string;
  line: number;
}

/** Keys with a shape of their own, so they are recognised anywhere. The lengths are limited to keep this fast on any input. */
const KEYS = [
  /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]{0,8000}?-----END [A-Z ]{0,30}PRIVATE KEY-----/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, // AWS
  /\b(?:gh[pousr]_\w{36,255}|github_pat_\w{50,255}|glpat-[\w-]{20,100})/g, // GitHub, GitLab
  /\b(?:sk|rk|whsec)[-_](?=[\w-]{0,250}\d)[\w-]{20,250}/g, // OpenAI, Anthropic, Stripe. The digit tells them from CSS names
  /\bxox[abeoprs]-[\w-]{10,250}/g, // Slack
  /\bAIza[\w-]{35}/g, // Google
  /\bnpm_\w{36}\b/g,
  /\bSG\.[\w-]{16,40}\.[\w-]{30,60}/g, // SendGrid
  /\beyJ[\w-]{10,2000}\.eyJ[\w-]{10,4000}\.[\w-]{10,1000}/g, // signed tokens
];
/** The password inside an address like postgres://user:password@host. */
const IN_ADDRESS = /(\b[a-z][a-z0-9+]{1,20}:\/\/[^\s:/@"'`]{0,100}:)([^\s/@"'`]{3,200})(?=@)/gi;
/** A quoted value given to something named like a secret. */
const NAMED = /((?:passw(?:or)?d|secret|token|api_?key|access_?key|private_?key|credential)\w{0,30}["'\]]{0,2}\s{0,5}[:=]\s{0,5}["'`])([^\s"'`]{16,300})(?=["'`])/gi;

const looksRandom = (value: string) => /\d/.test(value) && /[a-z]/i.test(value) && !/^[./]|:\/\/|\$\{/.test(value);
const stars = (text: string) => text.replace(/[^\r\n]/g, '*');

/**
 * Replaces keys and passwords with stars of the same length, so line numbers and the code
 * around them stay right. It can miss some, which people are told before they upload.
 */
export function hideSecrets(files: Map<string, string>): { files: Map<string, string>; hidden: Hidden[] } {
  const hidden = new Map<string, Hidden>();
  const clean = new Map<string, string>();
  for (const [file, original] of files) {
    const places: number[] = [];
    let text = original;
    for (const key of KEYS) {
      text = text.replace(key, (found, at: number) => {
        places.push(at);
        return stars(found);
      });
    }
    for (const [pattern, isSecret] of [[IN_ADDRESS, (v: string) => !/^\$|^<|^\*+$/.test(v)], [NAMED, looksRandom]] as const) {
      text = text.replace(pattern, (all, before: string, value: string, at: number) => {
        if (!isSecret(value)) return all;
        places.push(at + before.length);
        return before + stars(value);
      });
    }
    clean.set(file, text);
    // Nothing changes length, so places in the changed text are the same as in the original.
    let line = 1;
    let from = 0;
    for (const at of places.sort((a, b) => a - b)) {
      for (; from < at; from++) if (text[from] === '\n') line++;
      hidden.set(`${file}:${line}`, { file, line });
    }
  }
  return { files: clean, hidden: [...hidden.values()] };
}
