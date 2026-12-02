(() => {
  if (globalThis.foundationGitHubRefresh) return globalThis.foundationGitHubRefresh();

  const palette = ["keyword", "type", "string", "comment", "number", "attribute", "function"];
  const keywords = new Set([
    "package import as extern struct service methods enum state_machine pipeline saga",
    "contract attribute implements extends delegate fn ctor action task unsafe spawn",
    "let const var return discard if else while for in break continue select timeout",
    "match capture replace with new own view edit true false self state on from to",
  ].join(" ").split(" "));
  const types = /^(?:[iu](?:8|16|32|64|128|size)|f(?:32|64)|bool|void|never|[A-Z]\w*)$/;
  const tokens = new RegExp([
    String.raw`(?<comment>\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))`,
    String.raw`(?<string>"(?:\\[\s\S]|[^"\\])*"|'(?:\\.|[^'\\\n])')`,
    String.raw`(?<attribute>@[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)`,
    String.raw`(?<number>\b(?:0x[\da-fA-F_]+|0b[01_]+|0o[0-7_]+|[0-9][0-9_]*(?:\.[0-9][0-9_]*)?(?:[eE][+-]?[0-9][0-9_]*)?)\b)`,
    String.raw`(?<word>[A-Za-z_]\w*)`,
  ].join("|"), "g");

  const annotation = ["foundation", "foundation-lang", "fn"].flatMap(language => [
    `[data-lang="${language}" i]`,
    `.highlight-source-${language}`,
    `.language-${language}`,
  ]).join(",");
  const codeCell = "[data-testid='code-cell'], .react-file-line, td.blob-code-inner";
  const marked = "data-foundation-github-token";
  const painted = new WeakMap();

  function looksLikeFoundation(source) {
    return /^\s*(?:state_machine|saga|pipeline)\s+\w+\s*\{/m.test(source) ||
      /^\s*(?:service|contract)\s+\w+\s*\{/m.test(source) && /\b(?:fn|ctor|methods)\b/.test(source) ||
      /\b(?:fn|ctor)\s+\w+\s*\([^)]*\)\s*(?:void|bool|String|[iu](?:8|16|32|64|size)|[A-Z]\w*(?:<[^>]+>)?)\s*\{/.test(source);
  }

  function textSegments(elements) {
    const segments = [];
    let source = "";
    for (const [index, element] of elements.entries()) {
      if (index) source += "\n";
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.length) continue;
        segments.push({ node, start: source.length, end: source.length + node.length });
        source += node.data;
      }
    }
    return { source, segments };
  }

  function tokenKind(groups, previousWord) {
    if (!groups.word) return palette.find(name => groups[name] !== undefined);
    if (keywords.has(groups.word)) return "keyword";
    if (/^(fn|ctor|action)$/.test(previousWord)) return "function";
    return types.test(groups.word) ? "type" : "";
  }

  function color(elements, key, detect = false) {
    if (elements.every(element => {
      const known = painted.get(element);
      return known?.path === key && known.text === element.textContent &&
        known.firstChild === element.firstChild && known.lastChild === element.lastChild;
    })) return;
    const { source, segments } = textSegments(elements);
    if (!source || (detect && !looksLikeFoundation(source))) return;

    const parts = new Map();
    let segment = 0;
    let previousWord = "";
    for (const match of source.matchAll(tokens)) {
      const { groups } = match;
      const word = groups.word;
      const kind = tokenKind(groups, previousWord);
      previousWord = word || "";
      if (!kind) continue;
      const end = match.index + match[0].length;
      while (segment < segments.length && segments[segment].end <= match.index) segment++;
      for (let i = segment; i < segments.length && segments[i].start < end; i++) {
        const part = segments[i];
        if (part.node.parentElement?.hasAttribute(marked)) continue;
        if (!parts.has(part.node)) parts.set(part.node, []);
        parts.get(part.node).push({
          kind,
          start: Math.max(match.index - part.start, 0),
          end: Math.min(end, part.end) - part.start,
        });
      }
    }

    for (const [node, spans] of parts) {
      const fragment = document.createDocumentFragment();
      let offset = 0;
      for (const { kind, start, end } of spans) {
        if (offset < start) fragment.append(node.data.slice(offset, start));
        const token = document.createElement("span");
        token.setAttribute(marked, kind);
        token.textContent = node.data.slice(start, end);
        fragment.append(token);
        offset = end;
      }
      if (offset < node.length) fragment.append(node.data.slice(offset));
      node.replaceWith(fragment);
    }
    for (const element of elements) {
      painted.set(element, {
        path: key,
        text: element.textContent,
        firstChild: element.firstChild,
        lastChild: element.lastChild,
      });
    }
  }

  function refresh() {
    pending = false;
    let path = location.pathname;
    try { path = decodeURIComponent(path); } catch { /* Use the encoded path. */ }
    let rows = 0;
    const isFoundationFile = /^\/[^/]+\/[^/]+\/blob\/.+\.fn$/i.test(path);
    if (isFoundationFile) {
      const cells = [...document.querySelectorAll(codeCell)];
      const wrappers = [...document.querySelectorAll(".react-code-line-contents, .react-file-line")];
      const lines = cells.length ? cells : wrappers;
      rows = lines.length;
      if (rows) color(lines, path);
      else {
        const code = document.querySelector("main pre code, main pre, [role='main'] pre");
        if (code) {
          color([code], path);
          rows = 1;
        }
      }
    }
    for (const pre of document.querySelectorAll("pre")) {
      if (pre.closest(".react-code-file-contents, .react-code-lines, .blob-wrapper")) continue;
      const label = pre.closest(annotation) || pre.querySelector(annotation);
      if (label || pre.closest(".markdown-body")) color([pre.querySelector(":scope > code") || pre], path, !label);
    }
    const colored = document.querySelectorAll(`[${marked}]`);
    const owners = new Set([...colored].map(token =>
      token.closest(`${codeCell}, .react-code-line-contents, pre`)));
    const result = { blocks: owners.size, tokens: colored.length, rows, isFoundationFile };
    const status = JSON.stringify(result);
    if (document.documentElement.dataset.foundationGithubStatus !== status) {
      document.documentElement.dataset.foundationGithubStatus = status;
    }
    return result;
  }

  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(refresh, 40);
  }

  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  document.addEventListener("turbo:load", schedule);
  window.addEventListener("popstate", schedule);
  globalThis.foundationGitHubRefresh = refresh;
  return refresh();
})();
