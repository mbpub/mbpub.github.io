import { prepareMarkdownWithMath, renderMathPlaceholders } from "./math.js?v=20261210-2";

const content = document.querySelector("#content");
const siteTitle = document.querySelector("#site-title");
const siteDescription = document.querySelector("#site-description");
const homeLink = document.querySelector("#home-link");
const archiveLink = document.querySelector("#archive-link");
const footerTitle = document.querySelector("#footer-title");
const yearLabel = document.querySelector("#current-year");
const themeToggle = document.querySelector("#theme-toggle");
const themeIcon = document.querySelector("#theme-icon");
const footerTopControl = document.querySelector("#footer-top-control");
const headerPostNav = document.querySelector("#header-post-nav");
const footerPostNav = document.querySelector("#footer-post-nav");
const POSTS_PER_PAGE = 10;
const POST_NAV_TITLE_MAX_LENGTH = 24;

let posts = [];
let postsByPath = new Map();
let aboutPage = null;
let coverPage = null;
let blogBasePath = "";
let renderSequence = 0;
let mermaidRenderSequence = 0;
let hasRenderedRoute = false;
let loadingIndicatorTimer = 0;
let initialMermaidRefreshScheduled = false;

function showError(message) {
  clearRouteLoadingState();
  const heading = document.createElement("h1");
  heading.textContent = "Unable to load the blog";
  const detail = document.createElement("p");
  detail.textContent = message;
  content.replaceChildren(heading, detail);
}

function showRouteLoadingState() {
  clearTimeout(loadingIndicatorTimer);
  loadingIndicatorTimer = window.setTimeout(() => {
    const loading = document.createElement("p");
    loading.className = "route-loading";
    loading.setAttribute("role", "status");
    loading.setAttribute("aria-live", "polite");
    loading.setAttribute("aria-atomic", "true");
    loading.textContent = "Loading…";
    content.replaceChildren(loading);
  }, 120);
}

function clearRouteLoadingState() {
  clearTimeout(loadingIndicatorTimer);
  loadingIndicatorTimer = 0;
}

function setDocumentTitle(pageTitle) {
  document.title = `${siteTitle.textContent.trim()} - ${pageTitle}`;
}

function validateBlogUrl(value) {
  if (value === undefined || (typeof value === "string" && value.trim() === "")) {
    return null;
  }
  if (typeof value !== "string") {
    throw new Error("config.json blogUrl must be a URL string when provided.");
  }

  let url;
  try {
    url = new URL(value, document.baseURI);
  } catch {
    throw new Error("config.json blogUrl must be a valid HTTP or HTTPS URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("config.json blogUrl must use HTTP or HTTPS.");
  }
  return url.href;
}

function safeLocalStorageRead(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    console.warn("Could not read the saved theme preference.", error);
    return null;
  }
}

function setTheme(theme, persist = false) {
  const dark = theme === "dark";
  const nextThemeLabel = dark ? "Light mode" : "Dark mode";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  themeIcon.textContent = dark ? "☀︎" : "☾";
  themeToggle.title = nextThemeLabel;
  themeToggle.setAttribute("aria-label", nextThemeLabel);
  themeToggle.setAttribute("aria-pressed", String(dark));

  if (persist) {
    try {
      window.localStorage.setItem("engina-md-theme", dark ? "dark" : "light");
    } catch (error) {
      console.warn("Could not save the theme preference.", error);
    }
  }
}

function themeColor(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function mermaidThemeVariables() {
  return {
    background: themeColor("--mermaid-background", themeColor("--surface", "#fff")),
    primaryColor: themeColor("--mermaid-primary", "#e8eef9"),
    primaryTextColor: themeColor("--mermaid-primary-text", themeColor("--text", "#202020")),
    primaryBorderColor: themeColor("--mermaid-primary-border", themeColor("--accent", "#185abc")),
    secondaryColor: themeColor("--mermaid-secondary", "#eef3fb"),
    secondaryTextColor: themeColor("--mermaid-secondary-text", themeColor("--text", "#202020")),
    secondaryBorderColor: themeColor("--mermaid-secondary-border", themeColor("--border", "#d7d7d7")),
    tertiaryColor: themeColor("--mermaid-tertiary", "#f6f8fc"),
    tertiaryTextColor: themeColor("--mermaid-tertiary-text", themeColor("--text", "#202020")),
    tertiaryBorderColor: themeColor("--mermaid-tertiary-border", themeColor("--border", "#d7d7d7")),
    lineColor: themeColor("--mermaid-line", themeColor("--border", "#d7d7d7")),
    textColor: themeColor("--mermaid-text", themeColor("--text", "#202020")),
    mainBkg: themeColor("--mermaid-node", themeColor("--surface", "#fff")),
    secondBkg: themeColor("--mermaid-secondary", "#eef3fb"),
    tertiaryBkg: themeColor("--mermaid-tertiary", "#f6f8fc"),
    clusterBkg: themeColor("--mermaid-cluster", themeColor("--mermaid-tertiary", "#f6f8fc")),
    clusterBorder: themeColor("--mermaid-cluster-border", themeColor("--mermaid-primary-border", themeColor("--accent", "#185abc"))),
    defaultLinkColor: themeColor("--mermaid-link", themeColor("--mermaid-line", themeColor("--border", "#d7d7d7"))),
    edgeLabelBackground: themeColor("--mermaid-label-background", themeColor("--page", "#f6f6f6")),
    actorBkg: themeColor("--mermaid-node", themeColor("--surface", "#fff")),
    actorBorder: themeColor("--mermaid-primary-border", themeColor("--accent", "#185abc")),
    actorTextColor: themeColor("--mermaid-text", themeColor("--text", "#202020")),
    actorLineColor: themeColor("--mermaid-line", themeColor("--border", "#d7d7d7")),
    signalColor: themeColor("--mermaid-line", themeColor("--border", "#d7d7d7")),
    signalTextColor: themeColor("--mermaid-text", themeColor("--text", "#202020")),
    labelBoxBkgColor: themeColor("--mermaid-label-background", themeColor("--page", "#f6f6f6")),
    labelBoxBorderColor: themeColor("--mermaid-secondary-border", themeColor("--border", "#d7d7d7")),
    labelTextColor: themeColor("--mermaid-text", themeColor("--text", "#202020")),
    loopTextColor: themeColor("--mermaid-text", themeColor("--text", "#202020")),
    noteBkgColor: themeColor("--mermaid-note", themeColor("--mermaid-secondary", "#eef3fb")),
    noteBorderColor: themeColor("--mermaid-note-border", themeColor("--mermaid-secondary-border", themeColor("--border", "#d7d7d7"))),
    noteTextColor: themeColor("--mermaid-text", themeColor("--text", "#202020")),
    activationBorderColor: themeColor("--mermaid-primary-border", themeColor("--accent", "#185abc")),
    activationBkgColor: themeColor("--mermaid-secondary", "#eef3fb"),
    sequenceNumberColor: themeColor("--mermaid-primary-text", themeColor("--text", "#202020")),
    sectionBkgColor: themeColor("--mermaid-tertiary", "#f6f8fc"),
    altSectionBkgColor: themeColor("--mermaid-secondary", "#eef3fb"),
    gridColor: themeColor("--mermaid-line", themeColor("--border", "#d7d7d7")),
    cScale0: themeColor("--mermaid-scale-0", themeColor("--mermaid-primary", "#e8eef9")),
    cScale1: themeColor("--mermaid-scale-1", themeColor("--mermaid-secondary", "#eef3fb")),
    cScale2: themeColor("--mermaid-scale-2", themeColor("--mermaid-tertiary", "#f6f8fc"))
  };
}

function mermaidThemeCss() {
  const background = themeColor("--mermaid-background", themeColor("--surface", "#fff"));
  const text = themeColor("--mermaid-text", themeColor("--text", "#202020"));
  const primaryText = themeColor("--mermaid-primary-text", text);
  const secondaryText = themeColor("--mermaid-secondary-text", text);
  const tertiaryText = themeColor("--mermaid-tertiary-text", text);
  const noteText = themeColor("--mermaid-text", text);
  const line = themeColor("--mermaid-line", themeColor("--border", "#d7d7d7"));
  const labelBackground = themeColor("--mermaid-label-background", themeColor("--page", "#f6f6f6"));
  const noteBackground = themeColor("--mermaid-note", themeColor("--mermaid-secondary", "#eef3fb"));
  const noteBorder = themeColor("--mermaid-note-border", themeColor("--mermaid-secondary-border", themeColor("--border", "#d7d7d7")));
  return `
    svg {
      background: ${background};
      color: ${text};
    }

    .node rect,
    .node polygon,
    .node circle,
    .node ellipse,
    .node path {
      stroke-width: 2px;
    }

    .edgePath path,
    .flowchart-link,
    .relationshipLine,
    .actor-line,
    .messageLine0,
    .messageLine1,
    .loopLine,
    .activation0,
    .activation1 {
      stroke: currentColor !important;
      stroke-opacity: 1 !important;
    }

    text.nodeLabel,
    .label text,
    .cluster-label text,
    .edgeLabel text,
    .flowchart-label text,
    .actor,
    .messageText,
    .loopText,
    .noteText,
    .sectionTitle,
    .taskText,
    .taskTextOutsideRight,
    .taskTextOutsideLeft {
      fill: ${text} !important;
      color: ${text} !important;
    }

    .labelBkg,
    .edgeLabel rect {
      fill: ${labelBackground} !important;
    }

    .node.default > * {
      color: ${primaryText} !important;
    }

    .node.note rect,
    .note {
      fill: ${noteBackground} !important;
      stroke: ${noteBorder} !important;
    }

    .noteText {
      fill: ${noteText} !important;
      color: ${noteText} !important;
    }

    .section0,
    .section2 {
      fill: ${background} !important;
    }

    .section1,
    .section3 {
      fill: ${labelBackground} !important;
    }

    .grid .tick line,
    .grid path,
    .grid line {
      stroke: ${line} !important;
    }

    .taskTextOutsideRight,
    .taskTextOutsideLeft,
    .sectionTitle {
      fill: ${secondaryText} !important;
      color: ${secondaryText} !important;
    }

    .cluster-label text,
    .edgeLabel text {
      fill: ${tertiaryText} !important;
      color: ${tertiaryText} !important;
    }
  `;
}

function validBlogPath(path) {
  return (
    typeof path === "string" &&
    !path.startsWith("/") &&
    !path.includes("\\") &&
    path.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

function validPostPath(path) {
  return validBlogPath(path) && path.endsWith(".md");
}

function validateManifest(data) {
  if (!Array.isArray(data)) {
    throw new Error("blog/index.json must contain an array of posts.");
  }

  const seenPaths = new Set();
  return data.map((post) => {
    if (
      !post ||
      !validPostPath(post.path) ||
      typeof post.title !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(post.date) ||
      !Array.isArray(post.tags) ||
      !post.tags.every((tag) => typeof tag === "string")
    ) {
      throw new Error("blog/index.json contains an invalid post entry.");
    }

    const parsedDate = new Date(`${post.date}T00:00:00Z`);
    if (Number.isNaN(parsedDate.valueOf()) || parsedDate.toISOString().slice(0, 10) !== post.date) {
      throw new Error(`Invalid post date in blog/index.json: ${post.date}`);
    }
    if (seenPaths.has(post.path)) {
      throw new Error(`Duplicate post path in blog/index.json: ${post.path}`);
    }

    seenPaths.add(post.path);
    return {
      path: post.path,
      title: post.title,
      date: post.date,
      tags: [...new Set(post.tags.map((tag) => tag.trim()).filter(Boolean))]
    };
  }).sort((left, right) => right.date.localeCompare(left.date) || left.path.localeCompare(right.path));
}

function encodedPath(path) {
  return path.split("/").map((part) => encodeURIComponent(part)).join("/");
}

function postRoute(path, fragment = "") {
  return `#blog/${encodedPath(path)}${fragment}`;
}

function blogFileUrl(path) {
  return new URL(`blog/${encodedPath(path)}`, document.baseURI);
}

function withTimestamp(url) {
  const timestampedUrl = new URL(url);
  timestampedUrl.searchParams.set("t", String(Date.now()));
  return timestampedUrl;
}

function blogMarkdownUrl(path) {
  return withTimestamp(blogFileUrl(path));
}

function decodeRoutePath(encodedPathname) {
  const segments = encodedPathname.split("/").map((part) => {
    const decoded = decodeURIComponent(part);
    if (decoded.includes("/") || decoded.includes("\\")) {
      throw new Error("Invalid encoded path segment.");
    }
    return decoded;
  });
  const path = segments.join("/");
  if (!validPostPath(path)) {
    throw new Error("The requested post path is invalid.");
  }
  return path;
}

function createPostLink(post, label = post.title, { capitalize = false } = {}) {
  const link = document.createElement("a");
  link.href = postRoute(post.path);
  link.textContent = capitalize ? capitalizeWords(label) : label;
  return link;
}

function isStandalonePage(post) {
  return post.path === aboutPage?.path || post.path === coverPage?.path;
}

function latestPosts(limit = 5) {
  return posts.filter((post) => !isStandalonePage(post)).slice(0, limit);
}

function pageRoute(route, page, query = "", tag = "", year = "") {
  const params = new URLSearchParams();
  if (page > 1) {
    params.set("page", String(page));
  }
  if (year) {
    params.set("year", year);
  }
  if (query) {
    params.set("q", query);
  }
  if (tag) {
    params.set("tag", tag);
  }
  const queryString = params.toString();
  return `#${route}${queryString ? `?${queryString}` : ""}`;
}

function updateHashRoute(hash, replace = false) {
  const url = new URL(window.location.href);
  url.hash = hash;
  window.history[replace ? "replaceState" : "pushState"](null, "", url);
}

function parsePageNumber(value) {
  if (!value || !/^[1-9]\d*$/.test(value)) {
    return 1;
  }
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : 1;
}

function createPagination(onPageChange, initialPage = 1) {
  const navigations = [];

  function createNavigation() {
    const navigation = document.createElement("nav");
    navigation.className = "pagination";
    navigation.setAttribute("aria-label", "Pagination");

    const previous = document.createElement("button");
    previous.type = "button";
    previous.textContent = "Previous";
    previous.setAttribute("aria-label", "Previous page");
    const status = document.createElement("span");
    status.className = "pagination-status";
    status.setAttribute("aria-live", "polite");
    status.setAttribute("aria-atomic", "true");
    const next = document.createElement("button");
    next.type = "button";
    next.textContent = "Next";
    next.setAttribute("aria-label", "Next page");
    navigation.append(previous, status, next);
    previous.addEventListener("click", () => changePage(currentPage - 1));
    next.addEventListener("click", () => changePage(currentPage + 1));
    navigations.push({ navigation, previous, status, next });
    return navigation;
  }

  let currentPage = initialPage;
  let pageCount = 1;
  let totalItems = 0;

  function updateControls() {
    for (const { navigation, previous, status, next } of navigations) {
      previous.disabled = currentPage === 1;
      next.disabled = currentPage === pageCount;
      navigation.hidden = pageCount === 1;
      status.textContent = `${currentPage} of ${pageCount}`;
    }
  }

  function changePage(page) {
    if (page < 1 || page > pageCount || page === currentPage) {
      return;
    }
    currentPage = page;
    updateControls();
    onPageChange(currentPage);
  }

  function setTotal(total) {
    totalItems = total;
    pageCount = Math.max(1, Math.ceil(totalItems / POSTS_PER_PAGE));
    currentPage = Math.min(currentPage, pageCount);
    updateControls();
  }

  return {
    element: createNavigation(),
    createElement: createNavigation,
    get currentPage() {
      return currentPage;
    },
    reset() {
      currentPage = 1;
      updateControls();
    },
    setTotal
  };
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const SHELL_LANGUAGES = new Set(["bash", "sh", "shell", "zsh"]);
const CODE_LANGUAGE_LABELS = new Map([
  ["csharp", "c#"],
  ["plaintext", "text"]
]);
const SHELL_LITERALS = new Set(["false", "null", "true"]);
const SHELL_COMMAND_TOKEN = /^(?:[A-Za-z][A-Za-z0-9:_-]*|\.{1,2}\/[A-Za-z0-9._-]+)$/;

function highlightSpan(scope, value) {
  return `<span class="${scope}">${escapeHtml(value)}</span>`;
}

function formatCodeLanguageLabel(language) {
  const normalized = typeof language === "string" ? language.trim().toLocaleLowerCase() : "";
  if (!normalized || normalized === "mermaid" || normalized === "text" || normalized === "plaintext") {
    return "";
  }

  return CODE_LANGUAGE_LABELS.get(normalized) || normalized;
}

function shellTokenBoundary(value) {
  const match = /^[^\s|&;()\\]+/.exec(value);
  return match ? match[0] : "";
}

function shellNumberToken(value) {
  const match = /^(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)*(?:\/\d+)?)/.exec(value);
  return match ? match[0] : "";
}

function shellVariableToken(value) {
  if (value.startsWith("${")) {
    const match = /^\$\{[A-Za-z_][A-Za-z0-9_]*\}/.exec(value);
    return match ? match[0] : "";
  }

  const match = /^\$(?:[A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!_-])/.exec(value);
  return match ? match[0] : "";
}

function highlightShellLikeCode(source) {
  let html = "";
  let index = 0;
  let commandPosition = true;
  let commandSegment = false;

  while (index < source.length) {
    const rest = source.slice(index);
    const char = source[index];

    if (char === "\r") {
      html += "\r";
      index += 1;
      continue;
    }

    if (char === "\n") {
      html += "\n";
      index += 1;
      commandPosition = true;
      commandSegment = false;
      continue;
    }

    if (char === " " || char === "\t") {
      html += char;
      index += 1;
      continue;
    }

    if (rest.startsWith("&&") || rest.startsWith("||")) {
      const operator = rest.slice(0, 2);
      html += highlightSpan("hljs-operator", operator);
      index += operator.length;
      commandPosition = true;
      commandSegment = false;
      continue;
    }

    if (rest.startsWith("$(")) {
      html += highlightSpan("hljs-punctuation", "$(");
      index += 2;
      commandPosition = true;
      commandSegment = false;
      continue;
    }

    if (char === ")" || char === "(" || char === "|" || char === ";" || char === "\\") {
      html += highlightSpan("hljs-punctuation", char);
      index += 1;
      commandPosition = char === "(" || char === "|" || char === ";";
      commandSegment = false;
      continue;
    }

    if (char === "#") {
      const lineEnd = source.indexOf("\n", index);
      const comment = lineEnd === -1 ? rest : source.slice(index, lineEnd);
      html += highlightSpan("hljs-comment", comment);
      index += comment.length;
      commandPosition = false;
      commandSegment = false;
      continue;
    }

    if (char === "'" || char === "\"") {
      let cursor = index + 1;
      while (cursor < source.length) {
        const current = source[cursor];
        if (current === "\\" && char === "\"" && cursor + 1 < source.length) {
          cursor += 2;
          continue;
        }
        if (current === char) {
          cursor += 1;
          break;
        }
        cursor += 1;
      }
      const stringToken = source.slice(index, cursor);
      html += highlightSpan("hljs-string", stringToken);
      index = cursor;
      commandPosition = false;
      commandSegment = false;
      continue;
    }

    const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=(?=\S)/.exec(rest);
    if (assignment) {
      html += highlightSpan("hljs-variable", assignment[1]);
      html += highlightSpan("hljs-operator", "=");
      index += assignment[0].length;
      commandPosition = false;
      commandSegment = false;
      continue;
    }

    const variableToken = shellVariableToken(rest);
    if (variableToken) {
      html += highlightSpan("hljs-variable", variableToken);
      index += variableToken.length;
      commandPosition = false;
      commandSegment = false;
      continue;
    }

    const optionToken = /^(?:--?[A-Za-z0-9][A-Za-z0-9-]*)(?=$|[\s|&;()\\=:,])/.exec(rest)?.[0];
    if (optionToken) {
      html += highlightSpan("hljs-attr", optionToken);
      index += optionToken.length;
      commandPosition = false;
      commandSegment = false;
      continue;
    }

    const numberToken = shellNumberToken(rest);
    if (numberToken) {
      html += highlightSpan("hljs-number", numberToken);
      index += numberToken.length;
      commandPosition = false;
      commandSegment = false;
      continue;
    }

    const token = shellTokenBoundary(rest);
    if (!token) {
      html += escapeHtml(char);
      index += 1;
      commandPosition = false;
      commandSegment = false;
      continue;
    }

    if (SHELL_LITERALS.has(token)) {
      html += highlightSpan("hljs-literal", token);
    } else if ((commandPosition || commandSegment) && SHELL_COMMAND_TOKEN.test(token)) {
      html += highlightSpan("hljs-title function_", token);
      commandSegment = true;
    } else {
      html += escapeHtml(token);
      commandSegment = false;
    }

    index += token.length;
    commandPosition = false;
  }

  return html;
}

function truncatePostNavTitle(title) {
  if (title.length <= POST_NAV_TITLE_MAX_LENGTH) {
    return title;
  }
  return `${title.slice(0, POST_NAV_TITLE_MAX_LENGTH - 1).trimEnd()}…`;
}

function capitalizeWords(text) {
  return text.replace(/\b([a-z])/g, (match) => match.toUpperCase());
}

function buildPostNavigation(index) {
  const newer = index > 0 ? posts[index - 1] : null;
  const older = index < posts.length - 1 ? posts[index + 1] : null;
  const nodes = [];

  if (newer) {
    const newerLink = document.createElement("a");
    newerLink.href = postRoute(newer.path);
    newerLink.title = `Newer: ${capitalizeWords(newer.title)}`;
    newerLink.textContent = `← ${truncatePostNavTitle(newer.title)}`;
    nodes.push(newerLink);
  }

  if (older) {
    const olderLink = document.createElement("a");
    olderLink.href = postRoute(older.path);
    olderLink.title = `Older: ${capitalizeWords(older.title)}`;
    olderLink.innerHTML = `<span class="post-nav-title">${escapeHtml(truncatePostNavTitle(older.title))}&nbsp;<span class="post-nav-arrow" aria-hidden="true">→</span></span>`;
    nodes.push(olderLink);
  }

  return nodes;
}

function setPostNavigation(index = -1) {
  const links = index < 0 ? [] : buildPostNavigation(index);

  for (const navigation of [headerPostNav, footerPostNav]) {
    navigation.replaceChildren();
    for (const link of links) {
      navigation.append(link.cloneNode(true));
    }
    navigation.hidden = links.length === 0;
  }
}

function setHomeNavigation() {
  const links = [];
  const older = posts.length > 1 ? posts[1] : null;

  if (aboutPage) {
    const aboutLink = document.createElement("a");
    aboutLink.href = postRoute(aboutPage.path);
    aboutLink.title = `About: ${capitalizeWords(aboutPage.title)}`;
    aboutLink.className = "post-nav-button";
    aboutLink.textContent = aboutPage.title;
    links.push(aboutLink);
  } else if (older) {
    links.push(document.createElement("span"));
  }

  if (older) {
    const olderLink = document.createElement("a");
    olderLink.href = postRoute(older.path);
    olderLink.title = `Older: ${capitalizeWords(older.title)}`;
    olderLink.innerHTML = `<span class="post-nav-title">${escapeHtml(truncatePostNavTitle(older.title))}&nbsp;<span class="post-nav-arrow" aria-hidden="true">→</span></span>`;
    links.push(olderLink);
  }

  for (const navigation of [headerPostNav, footerPostNav]) {
    navigation.replaceChildren();
    for (const link of links) {
      navigation.append(link.cloneNode(true));
    }
    navigation.hidden = links.length === 0;
  }
}

function addPostMetadata(parent, post) {
  const metadata = document.createElement("div");
  metadata.className = "post-metadata";

  if (post.date) {
    const date = document.createElement("time");
    date.dateTime = post.date;
    date.title = post.path.split("/").at(-1) || post.path;

    const dateIcon = document.createElement("span");
    dateIcon.className = "post-date-icon";
    dateIcon.setAttribute("aria-hidden", "true");
    dateIcon.textContent = "▸";

    const dateText = document.createElement("span");
    dateText.textContent = post.date;

    date.append(dateIcon, dateText);
    metadata.append(date);
  }

  if (post.tags.length > 0) {
    metadata.append(createTagList(post.tags));
  }

  if (metadata.childElementCount > 0) {
    parent.append(metadata);
  }
}

function createTagList(tags, { lowercase = false } = {}) {
  const tagList = document.createElement("ul");
  tagList.className = "tag-list";
  tagList.setAttribute("aria-label", "Tags");
  for (const tag of tags) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    const displayTag = lowercase ? tag.toLocaleLowerCase() : tag;
    link.href = pageRoute("archive", 1, "", tag.toLocaleLowerCase());
    link.textContent = displayTag;
    link.setAttribute("aria-label", `Show posts tagged ${displayTag}`);
    item.append(link);
    tagList.append(item);
  }
  return tagList;
}

function filterArchivePosts(postsToFilter, query = "", tag = "", year = "") {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const normalizedTag = tag.trim().toLocaleLowerCase();

  return postsToFilter.filter((post) => {
    const matchesYear = year === "" || post.date.startsWith(year);
    const matchesQuery =
      normalizedQuery === "" ||
      post.title.toLocaleLowerCase().includes(normalizedQuery) ||
      post.tags.some((candidate) => candidate.toLocaleLowerCase().includes(normalizedQuery));
    const matchesTag =
      normalizedTag === "" ||
      post.tags.some((candidate) => candidate.toLocaleLowerCase() === normalizedTag);
    return matchesYear && matchesQuery && matchesTag;
  });
}

function safeBlogRelativePath(url) {
  if (url.origin !== window.location.origin || !url.pathname.startsWith(blogBasePath)) {
    return null;
  }

  try {
    const path = decodeURIComponent(url.pathname.slice(blogBasePath.length));
    return validBlogPath(path) ? path : null;
  } catch {
    return null;
  }
}

function markExternalLink(link, url) {
  link.classList.add("external-link");
  if (url.protocol === "http:" || url.protocol === "https:") {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }

  const indicator = document.createElement("span");
  indicator.className = "external-indicator";
  indicator.setAttribute("aria-hidden", "true");
  indicator.textContent = "↗";
  link.append(indicator);
}

function rewriteMarkdownUrls(fragment, post) {
  const sourceUrl = blogFileUrl(post.path);

  for (const link of fragment.querySelectorAll("a[href]")) {
    const originalHref = link.getAttribute("href");
    if (!originalHref) {
      continue;
    }
    if (originalHref === "#archive") {
      link.href = originalHref;
      continue;
    }
    if (originalHref.startsWith("#blog/")) {
      link.href = originalHref;
      continue;
    }
    if (originalHref.startsWith("#")) {
      link.href = postRoute(post.path, originalHref);
      continue;
    }

    let url;
    try {
      url = new URL(originalHref, sourceUrl);
    } catch {
      link.removeAttribute("href");
      continue;
    }

    if (url.protocol === "mailto:" || url.protocol === "tel:" || url.origin !== window.location.origin) {
      markExternalLink(link, url);
      link.href = url.href;
      continue;
    }

    const relativePath = safeBlogRelativePath(url);
    if (relativePath === null) {
      link.removeAttribute("href");
      link.classList.add("invalid-link");
      continue;
    }

    if (relativePath === "index.md") {
      link.href = "#archive";
    } else if (relativePath === aboutPage?.path) {
      link.href = postRoute(relativePath);
    } else if (relativePath.toLowerCase().endsWith(".md")) {
      link.href = postRoute(relativePath, url.hash);
    } else {
      link.href = url.href;
    }
  }

  for (const image of fragment.querySelectorAll("img[src]")) {
    const originalSrc = image.getAttribute("src");
    if (!originalSrc) {
      continue;
    }

    let url;
    try {
      url = new URL(originalSrc, sourceUrl);
    } catch {
      image.removeAttribute("src");
      continue;
    }

    if (url.protocol === "data:" && url.href.startsWith("data:image/")) {
      image.src = url.href;
      continue;
    }
    if (url.protocol === "https:" && url.origin !== window.location.origin) {
      image.src = url.href;
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      continue;
    }
    if (safeBlogRelativePath(url) === null) {
      image.removeAttribute("src");
      image.alt ||= "Image path is outside the blog content directory.";
      continue;
    }
    image.src = url.href;
    image.loading = "lazy";
  }
}

function removePostMetadataLines(markdown) {
  const lines = markdown.split(/\r?\n/);
  let titleRemoved = false;
  return lines.filter((line, index) => {
    if (index >= 5) {
      return true;
    }
    if (!titleRemoved && /^#\s+/.test(line)) {
      titleRemoved = true;
      return false;
    }
    return !/^\s*<!--\s*tags\s*:.*?-->\s*$/i.test(line);
  }).join("\n");
}

function normalizeMarkdownImageSizes(markdown) {
  return markdown.replace(/(^|[^`])!\[([^\]]*)\]\(([^)\s]+)\s+=([0-9]+)x([0-9]*)\)(?!`)/gm, (match, prefix, alt, path, width, height) => {
    const style = height === ""
      ? ` style="width:${width}px;height:auto;"`
      : ` style="width:${width}px;height:${height}px;"`;
    const size = height === ""
      ? ` width="${width}"`
      : ` width="${width}" height="${height}"`;
    return `${prefix}<img src="${path}" alt="${escapeHtml(alt)}"${size}${style}>\n`;
  });
}

function injectCoverLatestPosts(markdown) {
  if (!/^\s*<!--\s*last\s*-->\s*$/im.test(markdown)) {
    return markdown;
  }

  const latest = latestPosts(5);
  const section = latest.length === 0
    ? "## Latest Entries\n\nNo blog posts have been added yet."
    : `## Latest Entries\n\n${latest.map((post) => `- <a href="${postRoute(post.path)}">${escapeHtml(capitalizeWords(post.title))}</a>`).join("\n")}`;
  return markdown.replace(/^\s*<!--\s*last\s*-->\s*$/im, section);
}

function deriveStandalonePageTitle(path, markdown = "") {
  const heading = markdown.split(/\r?\n/, 5).find((line) => /^#\s+/.test(line));
  if (heading) {
    return heading.replace(/^#\s+/, "").trim();
  }
  const filename = path.split("/").at(-1) || path;
  return filename.replace(/\.md$/i, "").replace(/[-_]+/g, " ").trim() || "Page";
}

function renderMarkdown(markdown, post) {
  if (!window.marked?.parse || !window.DOMPurify?.sanitize || !window.hljs?.highlightElement || !window.mermaid) {
    throw new Error("A local Markdown, sanitizer, syntax-highlighting, or Mermaid library did not load.");
  }

  const preparedMarkdown = post.path === coverPage?.path ? injectCoverLatestPosts(markdown) : markdown;
  const normalizedMarkdown = normalizeMarkdownImageSizes(removePostMetadataLines(preparedMarkdown));
  const { markdown: markdownWithMath, mathSegments } = prepareMarkdownWithMath(normalizedMarkdown);
  const rawHtml = window.marked.parse(markdownWithMath, {
    gfm: true,
    breaks: false
  });
  const safeHtml = window.DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    ADD_TAGS: ["iframe"],
    ADD_ATTR: ["allow", "allowfullscreen", "frameborder", "height", "loading", "referrerpolicy", "src", "title", "width"],
    ALLOWED_URI_REGEXP: /^(?:(?:https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/)|https?:|mailto:|tel:|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
    FORBID_TAGS: ["style"],
    FORBID_ATTR: ["style"]
  });
  const template = document.createElement("template");
  template.innerHTML = safeHtml;
  renderMathPlaceholders(template.content, mathSegments);
  rewriteMarkdownUrls(template.content, post);
  return template.content;
}

async function copyCodeBlock(button, code) {
  const originalLabel = button.getAttribute("aria-label") || "Copy code";

  try {
    await navigator.clipboard.writeText(code.textContent || "");
    button.textContent = "✓";
    button.setAttribute("aria-label", "Copied");
  } catch {
    button.textContent = "⚠";
    button.setAttribute("aria-label", "Copy failed");
  }

  window.setTimeout(() => {
    button.textContent = "⧉";
    button.setAttribute("aria-label", originalLabel);
  }, 1500);
}

function openMermaidImage(button, svgElement) {
  const originalLabel = button.getAttribute("aria-label") || "Open Mermaid image";
  const originalText = button.dataset.originalIcon || button.textContent || "↗";

  try {
    if (!(svgElement instanceof SVGElement)) {
      throw new Error("Rendered diagram is unavailable.");
    }

    const exportedSvg = svgElement.cloneNode(true);
    exportedSvg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    if (!exportedSvg.getAttribute("xmlns:xlink")) {
      exportedSvg.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
    }

    const serializedSvg = new XMLSerializer().serializeToString(exportedSvg);
    const blob = new Blob([serializedSvg], { type: "image/svg+xml;charset=utf-8" });
    const blobUrl = URL.createObjectURL(blob);
    const openedWindow = window.open("", "_blank");

    if (!openedWindow) {
      URL.revokeObjectURL(blobUrl);
      throw new Error("The image window was blocked.");
    }

    openedWindow.opener = null;
    openedWindow.location.replace(blobUrl);

    window.setTimeout(() => {
      URL.revokeObjectURL(blobUrl);
    }, 60_000);

    button.textContent = "✓";
    button.setAttribute("aria-label", "Opened Mermaid image");
  } catch {
    button.textContent = "⚠";
    button.setAttribute("aria-label", "Open Mermaid image failed");
  }

  window.setTimeout(() => {
    button.textContent = originalText;
    button.setAttribute("aria-label", originalLabel);
  }, 1500);
}

function createMermaidControls(diagram, source) {
  const controls = document.createElement("div");
  controls.className = "code-block-controls";

  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.className = "code-copy-button mermaid-open-button";
  openButton.textContent = "↗";
  openButton.dataset.originalIcon = openButton.textContent;
  openButton.disabled = true;
  openButton.setAttribute("aria-label", "Open Mermaid image");
  openButton.title = "Open Mermaid image";
  openButton.addEventListener("click", () => {
    openMermaidImage(openButton, diagram.querySelector("svg"));
  });

  const sourceCode = document.createElement("code");
  sourceCode.textContent = source;

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "code-copy-button";
  copyButton.textContent = "⧉";
  copyButton.setAttribute("aria-label", "Copy Mermaid source");
  copyButton.title = "Copy Mermaid source";
  copyButton.addEventListener("click", () => {
    void copyCodeBlock(copyButton, sourceCode);
  });

  controls.append(openButton, copyButton);
  return { controls, openButton };
}

async function renderMermaidBlocks(blocks) {
  if (blocks.length === 0) {
    return;
  }

  const sequence = ++mermaidRenderSequence;
  window.mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    themeVariables: mermaidThemeVariables(),
    themeCSS: mermaidThemeCss()
  });

  for (const [index, block] of blocks.entries()) {
    const { source, wrapper, diagram, openButton } = block;
    wrapper.classList.remove("mermaid-block-error");
    openButton.disabled = true;
    openButton.setAttribute("aria-label", "Open Mermaid image");
    openButton.title = "Open Mermaid image";

    try {
      const renderId = `mermaid-${Date.now()}-${sequence}-${index}`;
      const { svg, bindFunctions } = await window.mermaid.render(renderId, source);

      if (sequence !== mermaidRenderSequence) {
        return;
      }

      const parser = new DOMParser();
      const svgDocument = parser.parseFromString(svg, "image/svg+xml");
      const svgElement = svgDocument.documentElement;

      if (svgElement?.tagName?.toLowerCase() !== "svg") {
        throw new Error("Mermaid did not return a valid SVG document.");
      }

      diagram.replaceChildren(document.importNode(svgElement, true));
      openButton.disabled = false;
      if (typeof bindFunctions === "function") {
        bindFunctions(diagram);
      }
    } catch (error) {
      if (sequence !== mermaidRenderSequence) {
        return;
      }

      wrapper.classList.add("mermaid-block-error");
      openButton.disabled = true;
      openButton.setAttribute("aria-label", "Open Mermaid image unavailable");
      openButton.title = "Open Mermaid image unavailable";
      const fallback = document.createElement("pre");
      fallback.className = "mermaid-error-source";
      fallback.textContent = source;
      const message = document.createElement("p");
      message.className = "mermaid-error-message";
      message.textContent = `Mermaid render error: ${error instanceof Error ? error.message : String(error)}`;
      diagram.replaceChildren(message, fallback);
    }
  }
}

function refreshMermaidDiagrams(container = content) {
  const blocks = [...container.querySelectorAll(".mermaid-block[data-mermaid-source]")].map((wrapper) => {
    const diagram = wrapper.querySelector(".mermaid-diagram");
    const openButton = wrapper.querySelector(".mermaid-open-button");

    if (!(diagram instanceof HTMLElement) || !(openButton instanceof HTMLButtonElement)) {
      return null;
    }

    return {
      source: wrapper.dataset.mermaidSource || "",
      wrapper,
      diagram,
      openButton
    };
  }).filter(Boolean);

  return renderMermaidBlocks(blocks);
}

function scheduleInitialMermaidRefresh() {
  if (initialMermaidRefreshScheduled) {
    return;
  }

  initialMermaidRefreshScheduled = true;
  let started = false;

  const rerender = () => {
    if (started) {
      return;
    }

    started = true;

    if (!content.querySelector(".mermaid-block[data-mermaid-source]")) {
      return;
    }

    void (async () => {
      for (const delay of [0, 90, 240]) {
        if (delay > 0) {
          await new Promise((resolve) => {
            window.setTimeout(resolve, delay);
          });
        }

        if (!content.querySelector(".mermaid-block[data-mermaid-source]")) {
          return;
        }

        try {
          await refreshMermaidDiagrams();
        } catch (error) {
          console.warn("Could not refresh Mermaid diagrams after the initial page load.", error);
          return;
        }
      }
    })();
  };

  requestAnimationFrame(rerender);
  if (document.readyState !== "complete") {
    window.addEventListener("load", rerender, { once: true });
  }
}

function toggleCodeWrap(button, wrapper) {
  const wrapped = wrapper.classList.toggle("code-block-wrapped");
  button.textContent = wrapped ? "↩" : "↔";
  button.setAttribute("aria-label", wrapped ? "Disable wrapped code" : "Enable wrapped code");
  button.title = wrapped ? "Disable wrapped code" : "Enable wrapped code";
}

async function appendHighlighting(container) {
  const mermaidBlocks = [];

  for (const code of container.querySelectorAll("pre code")) {
    const languageClass = [...code.classList].find((name) => name.startsWith("language-"));
    const language = languageClass?.slice("language-".length);
    const pre = code.parentElement;
    if (!pre) {
      continue;
    }

    if (language === "mermaid") {
      mermaidBlocks.push({ code, pre });
      continue;
    }

    const source = code.textContent || "";

    if (language && SHELL_LANGUAGES.has(language)) {
      code.innerHTML = highlightShellLikeCode(source);
      code.classList.add("hljs");
      code.dataset.highlighted = "yes";
    } else if (language && window.hljs.getLanguage(language)) {
      const highlighted = window.hljs.highlight(source, { language, ignoreIllegals: true });
      code.innerHTML = highlighted.value;
      code.classList.add("hljs");
      code.dataset.highlighted = "yes";
    }

    if (pre.parentElement?.classList.contains("code-block-wrapper")) {
      continue;
    }

    const wrapper = document.createElement("div");
    wrapper.className = "code-block-wrapper";
    pre.parentNode.insertBefore(wrapper, pre);
    wrapper.append(pre);

    const controls = document.createElement("div");
    controls.className = "code-block-controls";

    const languageLabel = formatCodeLanguageLabel(language);
    if (languageLabel) {
      const label = document.createElement("span");
      label.className = "code-block-language";
      const marker = document.createElement("strong");
      marker.className = "code-block-language-marker";
      marker.textContent = "@";
      const text = document.createElement("span");
      text.className = "code-block-language-name";
      text.textContent = languageLabel;
      label.append(marker, text);
      controls.append(label);
    }

    const wrapButton = document.createElement("button");
    wrapButton.type = "button";
    wrapButton.className = "code-wrap-button";
    wrapButton.textContent = "↔";
    wrapButton.setAttribute("aria-label", "Enable wrapped code");
    wrapButton.title = "Enable wrapped code";
    wrapButton.addEventListener("click", () => {
      toggleCodeWrap(wrapButton, wrapper);
    });

    const copyButton = document.createElement("button");
    copyButton.type = "button";
    copyButton.className = "code-copy-button";
    copyButton.textContent = "⧉";
    copyButton.setAttribute("aria-label", "Copy code");
    copyButton.title = "Copy code";
    copyButton.addEventListener("click", () => {
      void copyCodeBlock(copyButton, code);
    });

    controls.append(wrapButton, copyButton);
    wrapper.append(controls);
  }

  if (mermaidBlocks.length === 0) {
    return;
  }

  for (const [index, block] of mermaidBlocks.entries()) {
    const source = block.code.textContent || "";
    const wrapper = document.createElement("div");
    wrapper.className = "mermaid-block";
    wrapper.dataset.mermaidSource = source;

    const diagram = document.createElement("div");
    diagram.className = "mermaid-diagram";
    diagram.setAttribute("role", "img");
    diagram.setAttribute("aria-label", "Mermaid diagram");

    const { controls, openButton } = createMermaidControls(diagram, source);
    wrapper.append(diagram, controls);
    block.pre.replaceWith(wrapper);
    mermaidBlocks[index] = { source, wrapper, diagram, openButton };
  }

  await renderMermaidBlocks(mermaidBlocks);
}

function renderArchive({ page = 1, year = "", query = "", tag = "" } = {}) {
  setPostNavigation();
  setDocumentTitle("Archive");
  window.scrollTo(0, 0);

  const archivePosts = posts.filter((post) => !isStandalonePage(post));
  const heading = document.createElement("h1");
  const headingCount = document.createElement("span");
  headingCount.className = "archive-year-count";
  heading.append("Archive ", headingCount);

  const yearCounts = new Map();
  for (const post of archivePosts) {
    const postYear = post.date.slice(0, 4);
    yearCounts.set(postYear, (yearCounts.get(postYear) || 0) + 1);
  }

  const years = [...yearCounts.keys()].sort((left, right) => right.localeCompare(left));
  const allTags = [...new Set(archivePosts.flatMap((post) => post.tags))]
    .sort((left, right) => left.localeCompare(right, undefined, { sensitivity: "base" }));

  let selectedYear = years.includes(year) ? year : "";
  let selectedTag = allTags.find((candidate) => candidate.toLocaleLowerCase() === tag.toLocaleLowerCase())?.toLocaleLowerCase() || "";

  const controls = document.createElement("div");
  controls.className = "archive-controls";

  const searchGroup = document.createElement("div");
  searchGroup.className = "archive-search-group";
  const searchLabel = document.createElement("label");
  searchLabel.htmlFor = "archive-search";
  searchLabel.textContent = "Search posts";
  const search = document.createElement("input");
  search.type = "search";
  search.id = "archive-search";
  search.placeholder = "Search titles and tags";
  search.setAttribute("aria-label", "Search blog posts");
  search.value = query;
  searchGroup.append(searchLabel, search);

  const yearGroup = document.createElement("div");
  yearGroup.className = "archive-year-group";
  const yearLabel = document.createElement("label");
  yearLabel.htmlFor = "archive-year";
  yearLabel.textContent = "Filter by year";
  const yearSelect = document.createElement("select");
  yearSelect.id = "archive-year";
  const allYears = document.createElement("option");
  allYears.value = "";
  allYears.textContent = "All years";
  yearSelect.append(allYears);
  for (const availableYear of years) {
    const option = document.createElement("option");
    option.value = availableYear;
    option.textContent = availableYear;
    yearSelect.append(option);
  }
  yearSelect.value = selectedYear;
  yearGroup.append(yearLabel, yearSelect);
  yearGroup.hidden = years.length === 0;

  const filters = document.createElement("section");
  filters.className = "tag-filters archive-tag-filters";
  const filterHeading = document.createElement("h2");
  filterHeading.textContent = "Filter by tag";
  const tagList = document.createElement("ul");
  tagList.className = "filter-list";
  filters.append(filterHeading, tagList);

  const archiveLayout = document.createElement("div");
  archiveLayout.className = "search-layout archive-layout";

  const archiveMain = document.createElement("div");
  archiveMain.className = "archive-main";
  archiveMain.append(searchGroup, yearGroup);

  const list = document.createElement("div");
  list.className = "archive-list";

  let pagination;
  let topPagination;

  function currentArchiveRoute(pageNumber) {
    return pageRoute("archive", pageNumber, search.value, selectedTag, selectedYear);
  }

  function updateTagButtons() {
    for (const button of tagList.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.tag === selectedTag));
    }
  }

  function resetArchivePage() {
    pagination.reset();
    drawPage();
  }

  function drawPage({ scrollToTop = false } = {}) {
    const matchingPosts = filterArchivePosts(archivePosts, search.value, selectedTag, selectedYear);
    headingCount.textContent = `(${matchingPosts.length} ${matchingPosts.length === 1 ? "post" : "posts"})`;
    pagination.setTotal(matchingPosts.length);
    updateHashRoute(currentArchiveRoute(pagination.currentPage), true);
    list.replaceChildren();

    if (matchingPosts.length === 0) {
      const empty = document.createElement("p");
      empty.textContent = "No posts match the current filters.";
      list.append(empty);
      return;
    }

    let currentYear = "";
    let currentMonth = "";
    let monthList;

    const start = (pagination.currentPage - 1) * POSTS_PER_PAGE;
    for (const post of matchingPosts.slice(start, start + POSTS_PER_PAGE)) {
      const [postYear, month] = post.date.split("-");
      if (postYear !== currentYear) {
        currentYear = postYear;
        const yearHeading = document.createElement("h2");
        yearHeading.textContent = postYear;
        const countLabel = document.createElement("span");
        const count = yearCounts.get(postYear);
        countLabel.className = "archive-year-count";
        countLabel.textContent = `(${count} ${count === 1 ? "post" : "posts"})`;
        yearHeading.append(document.createTextNode(" "), countLabel);
        list.append(yearHeading);
        currentMonth = "";
      }
      if (month !== currentMonth) {
        currentMonth = month;
        const monthHeading = document.createElement("h3");
        monthHeading.textContent = new Date(`${postYear}-${month}-01T00:00:00Z`).toLocaleString(undefined, {
          month: "long",
          timeZone: "UTC"
        });
        monthList = document.createElement("ul");
        monthList.className = "archive-month";
        list.append(monthHeading, monthList);
      }

      const item = document.createElement("li");
      const date = document.createElement("time");
      date.dateTime = post.date;
      date.textContent = post.date;
      const details = document.createElement("div");
      details.className = "archive-post-details";
      details.append(createPostLink(post, post.title, { capitalize: true }));
      if (post.tags.length > 0) {
        details.append(createTagList(post.tags, { lowercase: true }));
      }
      item.append(date, details);
      monthList.append(item);
    }

    if (scrollToTop) {
      window.scrollTo(0, 0);
    }
  }

  const allTagsButton = document.createElement("button");
  allTagsButton.type = "button";
  allTagsButton.dataset.tag = "";
  allTagsButton.textContent = `All tags (${archivePosts.length})`;
  allTagsButton.setAttribute("aria-pressed", String(selectedTag === ""));
  allTagsButton.addEventListener("click", () => {
    selectedTag = "";
    updateTagButtons();
    resetArchivePage();
  });
  const allTagsItem = document.createElement("li");
  allTagsItem.append(allTagsButton);
  tagList.append(allTagsItem);

  for (const availableTag of allTags) {
    const count = archivePosts.filter((post) => post.tags.some((candidate) => candidate.toLocaleLowerCase() === availableTag.toLocaleLowerCase())).length;
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.tag = availableTag.toLocaleLowerCase();
    button.textContent = `${availableTag} (${count})`;
    button.setAttribute("aria-pressed", String(button.dataset.tag === selectedTag));
    button.addEventListener("click", () => {
      selectedTag = button.dataset.tag;
      updateTagButtons();
      resetArchivePage();
    });
    item.append(button);
    tagList.append(item);
  }

  search.addEventListener("input", resetArchivePage);
  yearSelect.addEventListener("change", () => {
    selectedYear = yearSelect.value;
    pagination.reset();
    updateHashRoute(currentArchiveRoute(pagination.currentPage));
    drawPage();
  });

  pagination = createPagination((pageNumber) => {
    updateHashRoute(currentArchiveRoute(pageNumber));
    drawPage({ scrollToTop: true });
  }, page);
  topPagination = pagination.createElement();

  archiveMain.append(controls, topPagination, list, pagination.element);
  archiveLayout.append(archiveMain, filters);

  function placeFiltersForViewport() {
    if (window.matchMedia("(max-width: 42rem)").matches) {
      archiveLayout.append(filters);
    } else {
      archiveLayout.insertBefore(filters, archiveLayout.firstElementChild?.nextElementSibling || null);
    }
  }

  placeFiltersForViewport();
  window.addEventListener("resize", placeFiltersForViewport);

  content.replaceChildren(heading, archiveLayout);
  drawPage();
}

async function copyHeadingLink(button, url) {
  const originalLabel = button.getAttribute("aria-label") || "Copy heading link";
  const originalText = button.dataset.originalIcon || button.textContent || "⛓";

  try {
    await navigator.clipboard.writeText(url);
    button.textContent = "✓";
    button.setAttribute("aria-label", "Copied heading link");
  } catch {
    button.textContent = "⚠";
    button.setAttribute("aria-label", "Copy heading link failed");
  }

  window.setTimeout(() => {
    button.textContent = originalText;
    button.setAttribute("aria-label", originalLabel);
  }, 1500);
}

function createTableOfContents(post, article) {
  const headings = [...article.querySelectorAll("h2, h3, h4, h5, h6")];
  if (headings.length === 0) {
    return null;
  }

  const nav = document.createElement("nav");
  nav.className = "table-of-contents";
  nav.setAttribute("aria-label", "Table of contents");
  const title = document.createElement("h2");
  title.textContent = "Contents";
  const list = document.createElement("ul");
  list.className = "toc-list";
  const usedIds = new Map();

  headings.forEach((heading, index) => {
    const label = heading.textContent.trim() || `Section ${index + 1}`;
    const baseId = label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || `section-${index + 1}`;
    const occurrence = (usedIds.get(baseId) || 0) + 1;
    usedIds.set(baseId, occurrence);
    const id = occurrence === 1 ? baseId : `${baseId}-${occurrence}`;
    const headingRoute = postRoute(post.path, `#${encodeURIComponent(id)}`);
    const headingUrl = new URL(headingRoute, document.baseURI).href;
    heading.id = id;

    const headingText = heading.textContent;
    heading.textContent = "";
    const headingLink = document.createElement("a");
    headingLink.className = "heading-anchor";
    headingLink.href = headingRoute;
    headingLink.textContent = headingText;
    headingLink.setAttribute("aria-label", `${headingText} section link`);

    const copyButton = document.createElement("button");
    copyButton.type = "button";
    copyButton.className = "heading-copy-button";
    copyButton.textContent = "⛓";
    copyButton.dataset.originalIcon = copyButton.textContent;
    copyButton.setAttribute("aria-label", "Copy heading link");
    copyButton.title = "Copy heading link";
    copyButton.addEventListener("click", () => {
      void copyHeadingLink(copyButton, headingUrl);
    });

    heading.append(copyButton, headingLink);

    const item = document.createElement("li");
    item.className = `toc-level-${heading.tagName.slice(1)}`;
    const link = document.createElement("a");
    link.href = headingRoute;
    link.textContent = label;
    item.append(link);
    list.append(item);
  });

  nav.append(title, list);
  return nav;
}

async function renderPost(path, fragment, sequence, scrollToContent = true) {
  const index = posts.findIndex((post) => post.path === path);
  const knownPost = index === -1
    ? aboutPage?.path === path
      ? aboutPage
      : null
    : posts[index];

  if (index === 0 && path !== aboutPage?.path) {
    setHomeNavigation();
  } else {
    setPostNavigation(index);
  }
  const response = await fetch(blogMarkdownUrl(path), { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Could not load ${path}: HTTP ${response.status}`);
  }
  const markdown = await response.text();

  if (sequence !== renderSequence) {
    return;
  }

  const post = knownPost || { path, title: deriveStandalonePageTitle(path, markdown), date: "", tags: [] };
  clearRouteLoadingState();
  setDocumentTitle(post.title);
  const heading = document.createElement("h1");
  heading.className = "post-title";
  heading.textContent = post.title;
  const article = document.createElement("article");
  article.className = "post-content";
  article.append(renderMarkdown(markdown, post));
  await appendHighlighting(article);
  const tableOfContents = createTableOfContents(post, article);
  const wrapper = document.createElement("div");
  wrapper.className = `post${tableOfContents ? " has-toc" : ""}`;
  wrapper.append(heading);
  addPostMetadata(wrapper, post);
  if (tableOfContents) {
    wrapper.append(tableOfContents);
  }
  wrapper.append(article);
  content.replaceChildren(wrapper);

  if (fragment) {
    requestAnimationFrame(() => {
      document.getElementById(fragment)?.scrollIntoView();
    });
  } else {
    window.scrollTo(0, 0);
  }
}

async function renderRoute() {
  const sequence = ++renderSequence;
  const isInitialRoute = !hasRenderedRoute;
  hasRenderedRoute = true;
  const rawRoute = window.location.hash.slice(1);

  if (!isInitialRoute) {
    showRouteLoadingState();
  }
  const queryPosition = rawRoute.indexOf("?");
  const routeName = queryPosition === -1 ? rawRoute : rawRoute.slice(0, queryPosition);
  const routeParams = new URLSearchParams(queryPosition === -1 ? "" : rawRoute.slice(queryPosition + 1));

  try {
    if (routeName === "archive" || routeName === "search") {
      clearRouteLoadingState();
      renderArchive({
        page: parsePageNumber(routeParams.get("page")),
        year: routeParams.get("year") || "",
        query: routeParams.get("q") || "",
        tag: routeParams.get("tag") || ""
      });
      return;
    }

    if (rawRoute.startsWith("blog/")) {
      const route = rawRoute.slice("blog/".length);
      const fragmentPosition = route.indexOf("#");
      const encodedPath = fragmentPosition === -1 ? route : route.slice(0, fragmentPosition);
      const encodedFragment = fragmentPosition === -1 ? "" : route.slice(fragmentPosition + 1);
      const path = decodeRoutePath(encodedPath);
      const fragment = encodedFragment ? decodeURIComponent(encodedFragment) : "";
      await renderPost(path, fragment, sequence, !isInitialRoute);
      return;
    }

    if (rawRoute !== "") {
      throw new Error(`Unknown route: #${rawRoute}`);
    }
    clearRouteLoadingState();
    if (coverPage) {
      setHomeNavigation();
      await renderPost(coverPage.path, "", sequence, false);
    } else if (posts.length > 0) {
      setHomeNavigation();
      await renderPost(posts[0].path, "", sequence, false);
    } else if (aboutPage) {
      await renderPost(aboutPage.path, "", sequence, false);
    } else {
      renderArchive();
    }
  } catch (error) {
    if (sequence === renderSequence) {
      setPostNavigation();
      setDocumentTitle("Error");
      showError(error instanceof Error ? error.message : String(error));
    }
  }
}

async function initialize() {
  if (!content || !siteTitle || !siteDescription || !homeLink || !archiveLink || !footerTitle || !yearLabel || !themeToggle || !themeIcon) {
    throw new Error("The page is missing required application elements.");
  }

  if (!footerTopControl) {
    throw new Error("The page is missing the footer top control.");
  }

  setTheme(safeLocalStorageRead("engina-md-theme") === "dark" ? "dark" : "light");
  themeToggle.addEventListener("click", () => {
    const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    setTheme(nextTheme, true);
    void refreshMermaidDiagrams();
  });
  footerTopControl.addEventListener("click", (event) => {
    event.preventDefault();
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    window.scrollTo({ top: 0, behavior });
  });

  const aboutPath = "about.md";
  const coverPath = "cover.md";
  const [configResponse, manifestResponse, aboutResponse, coverResponse] = await Promise.all([
    fetch(withTimestamp(new URL("config.json", document.baseURI)), { cache: "no-store" }),
    fetch(withTimestamp(new URL("blog/index.json", document.baseURI)), { cache: "no-store" }),
    fetch(blogMarkdownUrl(aboutPath), { cache: "no-store" }),
    fetch(blogMarkdownUrl(coverPath), { cache: "no-store" })
  ]);
  if (!configResponse.ok) {
    throw new Error(`Could not load config.json: HTTP ${configResponse.status}`);
  }
  if (!manifestResponse.ok) {
    throw new Error(`Could not load blog/index.json: HTTP ${manifestResponse.status}`);
  }
  if (!aboutResponse.ok && aboutResponse.status !== 404) {
    throw new Error(`Could not load blog/${aboutPath}: HTTP ${aboutResponse.status}`);
  }
  if (!coverResponse.ok && coverResponse.status !== 404) {
    throw new Error(`Could not load blog/${coverPath}: HTTP ${coverResponse.status}`);
  }

  const [config, manifest, aboutMarkdown, coverMarkdown] = await Promise.all([
    configResponse.json(),
    manifestResponse.json(),
    aboutResponse.ok ? aboutResponse.text() : Promise.resolve(""),
    coverResponse.ok ? coverResponse.text() : Promise.resolve("")
  ]);
  if (!config || typeof config.blogName !== "string" || config.blogName.trim() === "") {
    throw new Error("config.json must define a non-empty blogName.");
  }
  if (config.blogDescription !== undefined && typeof config.blogDescription !== "string") {
    throw new Error("config.json blogDescription must be a string when provided.");
  }
  const blogUrl = validateBlogUrl(config.blogUrl);
  const blogDescription = typeof config.blogDescription === "string" ? config.blogDescription.trim() : "";

  posts = validateManifest(manifest);
  aboutPage = aboutResponse.ok && aboutMarkdown.trim()
    ? {
        path: aboutPath,
        title: deriveStandalonePageTitle(aboutPath, aboutMarkdown),
        date: "",
        tags: []
      }
    : null;
  coverPage = coverResponse.ok && coverMarkdown.trim()
    ? {
        path: coverPath,
        title: deriveStandalonePageTitle(coverPath, coverMarkdown),
        date: "",
        tags: []
      }
    : null;
  if (coverPage) {
    posts = [coverPage, ...posts];
  }
  postsByPath = new Map(posts.map((post) => [post.path, post]));
  blogBasePath = new URL("blog/", document.baseURI).pathname;
  siteTitle.textContent = config.blogName;
  siteTitle.href = blogUrl || "./";
  siteDescription.textContent = blogDescription;
  siteDescription.hidden = blogDescription === "";
  homeLink.href = coverPage || posts.length > 0 ? "#" : aboutPage ? postRoute(aboutPage.path) : "#archive";
  archiveLink.href = "#archive";
  footerTitle.textContent = config.blogName;
  if (blogUrl) {
    const footerLink = document.createElement("a");
    footerLink.href = blogUrl;
    footerLink.textContent = config.blogName;
    footerTitle.replaceWith(footerLink);
  }
  document.title = config.blogName;
  yearLabel.textContent = String(new Date().getFullYear());
  document.documentElement.classList.add("js-ready");

  window.addEventListener("hashchange", renderRoute);
  window.addEventListener("popstate", renderRoute);
  await renderRoute();
  scheduleInitialMermaidRefresh();
}

initialize().catch((error) => {
  console.error("Blog initialization failed.", error);
  showError(error instanceof Error ? error.message : String(error));
});
