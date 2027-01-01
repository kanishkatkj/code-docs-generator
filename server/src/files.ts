// The web page uses this too, to leave files out before a folder is uploaded.

const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', '__MACOSX']);
const WANTED = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json|css|scss|sql|md|html|ya?ml|prisma)$/;
const UNWANTED = /\.min\.|(^|-)lock\.|^\.env/;
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SECRET = /^\.env(?!.*\.(example|sample|template)$)|^\.npmrc$|^id_(rsa|dsa|ecdsa|ed25519)$|\.(pem|key|p12|pfx)$/;

/** Folders with installed packages, built files or a tool's own settings. */
export const skipFolder = (name: string) => SKIP.has(name) || name.startsWith('.');
export const wantFile = (name: string) => WANTED.test(name) && !UNWANTED.test(name);
export const baseName = (file: string) => file.slice(file.lastIndexOf('/') + 1);
export const isCode = (file: string) => CODE.test(file);

/** Files that usually hold passwords or keys, so not templates like .env.example. They are never opened. */
export const mayHoldSecrets = (file: string) => SECRET.test(baseName(file));
