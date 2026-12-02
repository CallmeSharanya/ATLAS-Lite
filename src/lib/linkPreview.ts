/**
 * Server-side page fetch for "Add from link": returns a page's title so the
 * admin does not have to type it.
 *
 * Fetching admin-supplied URLs from the server is a classic SSRF risk, so
 * only public http(s) hosts are allowed: every address the name resolves to
 * (and every redirect hop) must be public, and the body is capped.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { extractPageInfo, guessSourceType, htmlToText, isPrivateAddress, pageMentions } from "./citer";
import { PlaceInputError } from "./places";
import type { SourceType } from "./narration";

const MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;

export type LinkPreview = { url: string; title: string; site: string; type: SourceType };

async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new PlaceInputError("That is not a valid web address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new PlaceInputError("Only http and https links can be added.");
  }
  if (url.username || url.password) throw new PlaceInputError("Links with a username or password are not allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (addresses.length === 0) throw new PlaceInputError("That website could not be found.");
  if (addresses.some(isPrivateAddress)) throw new PlaceInputError("That address is not a public website.");
  return url;
}

async function readCapped(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks).subarray(0, MAX_BYTES));
}

/** Fetch a public web page and return its title, site name and a guessed source type. */
export async function previewLink(raw: string): Promise<LinkPreview> {
  return (await fetchPage(raw)).preview;
}

/**
 * Check a source the LLM proposed: keep it only if the page exists and its
 * text mentions the topic (at least `min` of the keywords, two by default).
 * Returns null when the link is dead, blocked, not a web page, or about
 * something else.
 */
export async function verifyProposedSource(url: string, words: string[], min = 2): Promise<LinkPreview | null> {
  try {
    const page = await fetchPage(url);
    if (page.text === null) return null;
    return pageMentions(`${page.preview.title.toLowerCase()} ${page.text}`, words, min) ? page.preview : null;
  } catch {
    return null;
  }
}

/** Shared fetch: preview plus the visible text of HTML pages (null for files). */
async function fetchPage(raw: string): Promise<{ preview: LinkPreview; text: string | null }> {
  let url = await assertPublicUrl(raw.trim());
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { "user-agent": "AtlasLite/0.1 (source preview)", accept: "text/html,*/*;q=0.5" },
    }).catch(() => {
      throw new PlaceInputError("The page could not be reached. Check the link and try again.");
    });

    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      url = await assertPublicUrl(new URL(location, url).toString());
      continue;
    }
    if (!response.ok) throw new PlaceInputError(`The page answered with error ${response.status}.`);

    const contentType = response.headers.get("content-type") ?? "";
    const finalUrl = url.toString();
    if (!contentType.includes("html")) {
      // PDFs and other files: use the file name as a starting title.
      const name = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? url.hostname);
      return {
        preview: { url: finalUrl, title: name, site: url.hostname.replace(/^www\./, ""), type: guessSourceType(finalUrl) },
        text: null,
      };
    }
    const html = await readCapped(response);
    return {
      preview: { url: finalUrl, ...extractPageInfo(html, finalUrl), type: guessSourceType(finalUrl) },
      text: htmlToText(html),
    };
  }
  throw new PlaceInputError("The link redirects too many times.");
}
