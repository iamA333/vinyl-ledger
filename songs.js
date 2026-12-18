// Picks a random well-known song from Wikipedia and reads its article.
// Runs in the browser with no server; results are cached on this device. Text is CC BY-SA 4.0.

const API = "https://en.wikipedia.org/w/api.php";
// Only the best-linked (so, best-known) songs of each genre are picked from.
const POOL = 400;

// key: [label, article a song should link to, pattern its infobox genre must match]
const GENRES = {
  pop: ["Pop", "Pop music", /pop/i],
  rock: ["Rock", "Rock music", /rock/i],
  hiphop: ["Hip-hop", "Hip-hop", /hip[ -]?hop|\brap\b/i],
  rnb: ["R&B", "Rhythm and blues", /r&b|rhythm and blues/i],
  soul: ["Soul", "Soul music", /soul/i],
  country: ["Country", "Country music", /country/i],
  jazz: ["Jazz", "Jazz", /jazz|swing/i],
  electronic: ["Electronic", "Electronic music", /electro|house|techno|edm|trance|synth/i],
  metal: ["Metal", "Heavy metal music", /metal/i],
  folk: ["Folk", "Folk music", /folk/i],
};

// key: [label, Wikipedia categories its songs are filed under (either one will do),
//       pattern the song's stated language must match]
// English has none: Wikipedia files only non-English songs by language, so English songs are
// found by genre, leaving out songs filed under the other languages. Genres apply only to English.
const LANGUAGES = {
  english: ["English", [], null],
  hindi: ["Hindi", ["Hindi-language songs", "Hindi film songs"], /\bhindi\b/i],
  tamil: ["Tamil", ["Tamil-language songs", "Tamil film songs"], /\btamil\b/i],
  malayalam: ["Malayalam", ["Malayalam-language songs", "Malayalam film songs"], /\bmalayalam\b/i],
};
const OTHER_LANGUAGES = Object.values(LANGUAGES).flatMap(([, categories]) => categories);

const ORIGIN_HEADING = /background|writing|written|composition|inspiration|origin|conception|creation|development|history/i;
const OFF_TOPIC_HEADING = /reception|chart|cover|legacy|video|live|usage|media|accolade/i;
// Phrases that say where a song came from.
const WHY = /\binspired (by|to write)\b|\b(the )?inspiration (for|behind|came)\b|\bidea for the (song|lyrics?|title)\b|\bcame up with the (idea|title|lyrics?|concept|song)\b|\b(wrote|written|composed|penned)\b[^.]{0,80}?\b(about|after|because|as an? (response|tribute|reaction|way|means)|in response|for (his|her|their) (late )?(wife|husband|partner|girlfriend|boyfriend|son|daughter|mother|father|friend|children|child))\b|\bthe (song|lyrics?) (is|are|was|were) about\b/i;
// Rumours and music videos are not the writer's reason.
const NOT_ORIGIN = /\b(video|director|remix|cover version|believed|rumou?red|speculat|denied)/i;
// Sheet-music details read as noise.
const TECHNICAL = /\b(key of|[A-G][♯♭#]? (major|minor)|tempo|beats per minute|bpm|time signature|vocal range|sheet music|music sheet|musicnotes|chord progression)\b/i;
// Case matters here: "Em7" and "Am11" are chords, "am" is a word.
const CHORD_NAMES = /\b[A-G][♯♭#]?(m|maj|sus)\d+\b|\bDADGBD\b|\bdrop D\b/;
// Sentences opening like this lean on something said earlier.
const NEEDS_CONTEXT = /^["“]?(he|she|they|it|its|his|her|their|this|that|these|those|the two|the pair|the duo|the former|the latter|there|here|however|also|then|and|but|so|such|both|another|later|afterwards?|after that|soon|eventually|additionally|furthermore|moreover|in addition|similarly|instead|nevertheless|meanwhile|subsequently|as a result|for example|at the time|during this|following this)\b/i;
const LIMIT = 600;
// Keeps initials and titles ("B. B. King", "Mr. Jones") inside their sentence.
const SENTENCE_END = /(?:(?<=[.!?])|(?<=[.!?]["”]))(?<!\b[A-Z]\.)(?<!\b(?:Mr|Ms|Dr|St|Jr|vs)\.)\s+(?=[A-Z"“])/;

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/* ---------- Cache ---------- */
// Change the number whenever the shape of saved data changes, so old entries are ignored.
const STORE = "vinyl:3:";
const DAY = 24 * 60 * 60 * 1000;
const memory = new Map();

function forgetSaved() {
  Object.keys(localStorage).filter(key => key.startsWith(STORE)).forEach(key => localStorage.removeItem(key));
}

function keep(key, value) {
  const entry = JSON.stringify({ at: Date.now(), value });
  try {
    localStorage.setItem(STORE + key, entry);
  } catch {
    // Storage is full or switched off: start over, and carry on without it if that fails too.
    try { forgetSaved(); localStorage.setItem(STORE + key, entry); } catch {}
  }
}

// Returns a saved result if it is fresh enough; otherwise produces and saves it.
// Requests already under way are shared, so the same thing is never fetched twice at once.
async function saved(key, days, produce) {
  if (!memory.has(key)) {
    const job = (async () => {
      try {
        const hit = JSON.parse(localStorage.getItem(STORE + key));
        if (hit && Date.now() - hit.at < days * DAY) return hit.value;
      } catch {}
      const value = await produce();
      keep(key, value);
      return value;
    })();
    memory.set(key, job);
    job.catch(() => memory.delete(key));  // failures are retried next time
  }
  // A copy, so callers can change what they get without changing the cache.
  return structuredClone(await memory.get(key));
}

async function wikipedia(url) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { headers: { "Api-User-Agent": "vinyl-ledger/1.0 (local hobby app)" } });
    if (response.status === 429 && attempt < 2) {
      // Wikipedia asks us to slow down; wait as long as it says.
      await pause(1000 * Math.min(Number(response.headers.get("Retry-After")) || 5, 15));
      continue;
    }
    if (!response.ok) throw new Error(`Wikipedia answered ${response.status}`);
    return response.json();
  }
}

function api(params) {
  const url = `${API}?${new URLSearchParams({ ...params, format: "json", formatversion: 2, origin: "*" })}`;
  // Searches are small and worth saving. Whole articles are not; readSong saves what it reads.
  return params.action === "query" ? saved(`search:${url}`, 1, () => wikipedia(url)) : wikipedia(url);
}

const tidy = text => text.replace(/\s+/g, " ").trim();

// Infobox cells list things on separate lines; join them with commas.
function cellText(cell) {
  const copy = cell.cloneNode(true);
  copy.querySelectorAll("br, li").forEach(node => node.before("\u0001"));
  return copy.textContent.split("\u0001").map(part => tidy(part).replace(/^,|,$/g, "")).filter(Boolean).join(", ");
}

// A passage reads on its own: no cut-off quotation, quoted lyrics or music-theory detail.
function readable(text) {
  const count = mark => text.split(mark).length - 1;
  return text.length >= 80 && text.length <= LIMIT && !text.includes("/ ") && !TECHNICAL.test(text)
    && /[.!?]["”']?$/.test(text) && !/^the b-side/i.test(text) && !CHORD_NAMES.test(text)
    && count('"') % 2 === 0 && count("“") === count("”") && count("(") === count(")");
}

// The sentences leading up to sentence `end`, starting as early in the paragraph as fits,
// so names are introduced before "he" or "it" refers back to them.
function passageEndingAt(sentences, end) {
  for (let start = 0; start <= end; start++) {
    if (NEEDS_CONTEXT.test(sentences[start])) continue;
    let text = sentences.slice(start, end + 1).join(" ");
    if (!readable(text)) continue;
    // Keep a follow-on sentence that completes the thought.
    const next = sentences[end + 1];
    if (next && NEEDS_CONTEXT.test(next) && readable(`${text} ${next}`)) text += ` ${next}`;
    return text;
  }
  return null;
}

// The reason the song was written, then other background, at most one per paragraph.
function stories(paragraphs) {
  const why = [], background = [], about = [];
  for (const { section, heading, text } of paragraphs) {
    const origin = ORIGIN_HEADING.test(heading);
    // Elsewhere (charts, covers), "inspired" means something else.
    if (heading && (!origin || OFF_TOPIC_HEADING.test(section))) continue;
    const sentences = text.split(SENTENCE_END);

    let reason = null;
    for (let i = 0; i < sentences.length && !reason; i++) {
      if (WHY.test(sentences[i]) && !NOT_ORIGIN.test(sentences[i])) reason = passageEndingAt(sentences, i);
    }
    if (reason) {
      why.push({ label: "Why it was written", text: reason, origin });
      continue;
    }
    // No stated reason: tell the paragraph from its opening, as far as fits.
    let opening = null;
    for (let end = Math.min(sentences.length, 3) - 1; end >= 0 && !opening; end--) {
      const candidate = sentences.slice(0, end + 1).join(" ");
      if (!NEEDS_CONTEXT.test(candidate) && !NOT_ORIGIN.test(candidate) && readable(candidate)) opening = candidate;
    }
    if (!opening) continue;
    if (origin) background.push({ label: "Behind the song", text: opening });
    else about.push({ label: "About the song", text: opening });
  }
  // The introduction only repeats the background sections, so use it when they give no reason.
  const reasons = why.some(w => w.origin) ? why.filter(w => w.origin) : why;
  const found = [...reasons.slice(0, 3), ...background.slice(0, 2)];
  return found.length > 1 ? found : [...found, ...about.slice(0, 1)];
}

// As many whole sentences from the start of a paragraph as fit, or null if too little.
function openingLines(text) {
  let lines = "";
  for (const sentence of text.split(SENTENCE_END)) {
    if ((lines + sentence).length > LIMIT) break;
    lines = `${lines} ${sentence}`.trim();
  }
  return lines.length >= 40 ? lines : null;
}

// Returns null if the article isn't a usable song of the wanted genre and language.
// The language is checked against the infobox, or the opening paragraph if the infobox doesn't say.
async function readSong(title, genrePattern, languagePattern) {
  const song = await saved(`song:${title}`, 7, () => parseSong(title));
  return song && (!genrePattern || genrePattern.test(song.genre))
    && (!languagePattern || languagePattern.test(song.language || song.lead)) ? song : null;
}

async function parseSong(title) {
  const data = await api({ action: "parse", page: title, prop: "text", redirects: 1, disablelimitreport: 1, disabletoc: 1 });
  if (!data.parse) return null;
  // DOMParser builds an inert document: no scripts run and no images load.
  const doc = new DOMParser().parseFromString(data.parse.text, "text/html");
  doc.querySelectorAll('style, script, sup, .mw-editsection, [style*="display:none"], [style*="display: none"]')
    .forEach(node => node.remove());
  const box = doc.querySelector("table.infobox");
  if (!box) return null;

  let artist = "", album = "";
  const fields = {};
  for (const row of box.querySelectorAll("tr")) {
    const label = row.querySelector(":scope > .infobox-label");
    const value = row.querySelector(":scope > .infobox-data");
    if (label && value) {
      fields[tidy(label.textContent).replace(/\(s\)|s$/g, "")] ??= cellText(value);
      continue;
    }
    const header = row.querySelector(":scope > th:not(.infobox-above)");
    if (!header) continue;
    const text = tidy(header.textContent);
    artist ||= text.match(/\bby (.+)/)?.[1] ?? "";
    album ||= text.match(/\bfrom\b.*?\b(?:album|EP|soundtrack|mixtape|musical|film)\b,? (.+)/)?.[1] ?? "";
  }
  const genre = fields.Genre ?? "";
  // Film songs sometimes name the singer or composer instead of an artist.
  artist ||= fields.Singer ?? fields.Composer ?? "";
  if (!artist) return null;

  let section = "", heading = "";
  const paragraphs = [];
  for (const node of doc.querySelectorAll("h2, h3, p")) {
    if (node.closest("table, figure, blockquote")) continue;
    const text = tidy(node.textContent);
    if (node.tagName === "H2") section = heading = text;
    else if (node.tagName === "H3") heading = text;
    else if (text) paragraphs.push({ section, heading, text });
  }
  let facts = stories(paragraphs), short = false;
  // Short articles may have no passage that reads well on its own. Their opening lines
  // still say what the song is; they are used only where songs are scarce (see songFrom).
  if (!facts.length) {
    const opening = openingLines(paragraphs.find(p => !p.heading)?.text ?? "");
    if (!opening) return null;
    facts = [{ label: "About the song", text: opening }];
    short = true;
  }

  const source = box.querySelector(".infobox-image img")?.getAttribute("src") ?? "";
  const cover = source.startsWith("//") ? `https:${source}` : source;
  const above = box.querySelector(".infobox-above");
  return {
    id: title,
    title: tidy(above?.textContent ?? title).replace(/^["“]|["”]$/g, ""),
    artist, album, genre,
    language: fields.Language ?? "",
    lead: paragraphs.find(p => !p.heading)?.text.slice(0, 400) ?? "",
    released: fields.Released ?? "",
    writer: fields.Songwriter ?? "",
    cover: /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(cover) ? cover : "",
    facts, short,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
  };
}

// Compares names loosely: no accents, punctuation, "the" or bracketed extras.
const simplify = text => text.normalize("NFKD").toLowerCase()
  .replace(/\(.*?\)|\[.*?\]/g, "").replace(/\bthe\b|&|\band\b/g, "").replace(/[^a-z0-9]/g, "");

const leadArtist = artist => artist.split(/\s+(?:featuring|feat\.?|ft\.?|with|and|&)\s+|,/i)[0];

// Don't add media=music to searches: on iPhone and iPad, Apple then redirects to the
// Music app (a musics:// address) and the request fails. "entity" already limits results.
// Only these fields are used, so only these are saved.
const APPLE_FIELDS = ["kind", "trackId", "trackName", "artistName", "previewUrl", "trackViewUrl", "trackTimeMillis",
  "trackNumber", "discNumber", "collectionId", "collectionName", "collectionViewUrl", "artworkUrl100",
  "releaseDate", "primaryGenreName"];

function apple(path, params) {
  const url = `https://itunes.apple.com/${path}?${new URLSearchParams(params)}`;
  return saved(`apple:${url}`, 1, async () => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Apple answered ${response.status}`);
    return (await response.json()).results.map(result =>
      Object.fromEntries(APPLE_FIELDS.filter(field => field in result).map(field => [field, result[field]])));
  });
}

const toTrack = t => ({
  id: t.trackId, title: t.trackName, artist: t.artistName, audio: t.previewUrl ?? "",
  page: t.trackViewUrl, millis: t.trackTimeMillis, number: t.trackNumber, disc: t.discNumber,
  albumId: t.collectionId, albumName: t.collectionName ?? "",
  released: t.releaseDate ?? "", genre: t.primaryGenreName ?? "",
});

// Finds the Wikipedia article for one particular recording. Null if there isn't one.
async function findStory({ title, artist }) {
  const plain = title.replace(/\s*[([].*?[)\]]/g, "");
  const singer = simplify(leadArtist(artist)), wanted = simplify(title);
  const search = await api({
    action: "query", list: "search", srlimit: 5,
    srsearch: `"${plain.replaceAll('"', "")}" ${leadArtist(artist)} hastemplate:"Infobox song"`,
  });
  for (const hit of search.query.search.filter(h => simplify(h.title) === wanted).slice(0, 3)) {
    const found = await readSong(hit.title);
    // Many songs share a name, so the singer has to match too.
    if (found && simplify(found.artist).includes(singer)) return found;
  }
  return null;
}

// Finds the official 30-second preview on Apple's free search service.
// Returns null rather than risk playing the wrong song or a karaoke copy.
async function findPreview({ title, artist, album }) {
  const lead = leadArtist(artist);
  const results = await apple("search", { term: `${lead} ${title}`, entity: "song", limit: 25 });
  const wanted = simplify(title), singer = simplify(lead);
  const matches = results.filter(track =>
    track.previewUrl && singer && simplify(track.artistName).includes(singer) && simplify(track.trackName) === wanted);
  const original = matches.filter(t => !/karaoke|tribute|live|remix/i.test(`${t.trackName} ${t.collectionName}`));
  // Prefer the copy on the album Wikipedia names, over compilations.
  const match = (album && original.find(t => simplify(t.collectionName ?? "") === simplify(album)))
    ?? original[0] ?? matches[0];
  return match ? toTrack(match) : null;
}

// The cover and track list of the song's album. Falls back to the release the preview came from.
async function findAlbum({ artist, album }, preview) {
  const singer = simplify(leadArtist(artist));
  let id = preview?.albumId;
  // No need to search if the preview already came from that album.
  if (album && simplify(preview?.albumName ?? "") !== simplify(album)) {
    const results = await apple("search", { term: `${leadArtist(artist)} ${album}`, entity: "album", limit: 25 });
    const matches = results.filter(a =>
      singer && simplify(a.artistName).includes(singer) && simplify(a.collectionName) === simplify(album));
    if (matches.length) id = matches[0].collectionId;
  }
  if (!id) return null;
  const [info, ...rest] = await apple("lookup", { id, entity: "song", limit: 200 });
  if (!info) return null;
  return {
    name: info.collectionName,
    artist: info.artistName,
    year: info.releaseDate?.slice(0, 4) ?? "",
    page: info.collectionViewUrl,
    cover: info.artworkUrl100?.replace("100x100", "600x600") ?? "",
    tracks: rest.filter(t => t.kind === "song").map(toTrack)
      .sort((a, b) => a.disc - b.disc || a.number - b.number),
  };
}

const pickOne = list => list[Math.floor(Math.random() * list.length)];

// Picks a well-known song, preferring one with an album and a real origin story.
// With no language, each spin picks one. Genres apply only to English.
async function randomSong(genre, language, seen) {
  const [name, categories, spoken] = LANGUAGES[language] ?? LANGUAGES[pickOne(Object.keys(LANGUAGES))];
  if (!categories.length) {
    // English: by genre, a random one if none is chosen, leaving out the other languages.
    const [, topic, pattern] = GENRES[genre] ?? GENRES[pickOne(Object.keys(GENRES))];
    const others = OTHER_LANGUAGES.map(category => `-incategory:"${category}"`).join(" ");
    return songFrom(`linksto:"${topic}" ${others}`, seen, pattern);
  }
  // The language's own song lists, then song articles about the language, most relevant
  // first, that say they are sung in it. Sorting those by fame instead would put big hits that
  // only mention it in passing first. Songs filed under other languages stay in: a Malayalam
  // song can come from a Tamil film. Songs are scarce here, so short articles will do.
  for (const category of [...categories].sort(() => Math.random() - 0.5)) {
    const found = await songFrom(`incategory:"${category}"`, seen, null, null, { short: true });
    if (found) return found;
  }
  return songFrom(`"${name}"`, seen, null, spoken, { short: true, byRelevance: true });
}

// A song from a Wikipedia search among song articles, or null if none will do.
async function songFrom(terms, seen, pattern, spoken, { short = false, byRelevance = false } = {}) {
  const search = {
    action: "query", list: "search", srlimit: 40, srsearch: `hastemplate:"Infobox song" ${terms}`,
    ...(byRelevance ? {} : { srsort: "incoming_links_desc" }),
  };
  const total = (await api(search)).query.searchinfo.totalhits;
  if (!total) return null;
  // By relevance, only the top of the list is close enough to the topic.
  const offset = Math.floor(Math.random() * Math.max(1, Math.min(total, byRelevance ? 60 : POOL) - 40));
  const hits = (await api({ ...search, sroffset: offset })).query.search.map(hit => hit.title);
  hits.sort(() => Math.random() - 0.5);

  // Read two articles at a time: quicker than one by one, and gentle on Wikipedia.
  const unseen = hits.filter(t => !seen.includes(t));
  // A small pool can run out; then a repeat beats no song at all.
  const candidates = (unseen.length ? unseen : hits).slice(0, short ? 12 : 8);
  let fallback = null;
  for (let i = 0; i < candidates.length; i += 2) {
    const batch = await Promise.allSettled(candidates.slice(i, i + 2).map(title => readSong(title, pattern, spoken)));
    const songs = batch.map(result => result.value).filter(song => song && (short || !song.short));
    const best = songs.find(song => song.facts[0].label === "Why it was written" && song.album);
    if (best) return best;
    fallback ??= songs[0] ?? null;
    // Settle for a plainer song rather than keep the listener waiting.
    if (fallback && i >= 2) break;
    if (!fallback && batch.every(result => result.status === "rejected")) throw batch[0].reason;
  }
  return fallback;
}
