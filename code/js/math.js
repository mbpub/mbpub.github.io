const INLINE_PLACEHOLDER_PREFIX = "MATHINLINE";
const BLOCK_PLACEHOLDER_PREFIX = "MATHBLOCK";
const GREEK_LETTERS = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  omicron: "ο",
  pi: "π",
  rho: "ρ",
  sigma: "σ",
  tau: "τ",
  upsilon: "υ",
  phi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Upsilon: "Υ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω"
};
const OPERATOR_SYMBOLS = {
  cdot: "·",
  times: "×",
  pm: "±",
  mp: "∓",
  leq: "≤",
  geq: "≥",
  neq: "≠",
  approx: "≈",
  to: "→",
  leftarrow: "←",
  rightarrow: "→",
  infty: "∞"
};

function createPlaceholder(prefix, index) {
  return `${prefix}${index}X`;
}

function isEscaped(text, index) {
  let slashCount = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor -= 1) {
    slashCount += 1;
  }
  return slashCount % 2 === 1;
}

function findClosingDelimiter(text, startIndex, delimiter) {
  for (let index = startIndex; index < text.length; index += 1) {
    if (!text.startsWith(delimiter, index) || isEscaped(text, index)) {
      continue;
    }
    return index;
  }
  return -1;
}

function findLineStart(text, index) {
  let lineStart = index;
  while (lineStart > 0 && text[lineStart - 1] !== "\n") {
    lineStart -= 1;
  }
  return lineStart;
}

function readFencedCodeBlock(text, startIndex) {
  const marker = text[startIndex];
  if (marker !== "`" && marker !== "~") {
    return null;
  }

  const lineStart = findLineStart(text, startIndex);
  if (!/^[ \t]{0,3}$/.test(text.slice(lineStart, startIndex))) {
    return null;
  }

  let fenceLength = 0;
  while (text[startIndex + fenceLength] === marker) {
    fenceLength += 1;
  }

  if (fenceLength < 3) {
    return null;
  }

  let cursor = text.indexOf("\n", startIndex);
  if (cursor === -1) {
    return { endIndex: text.length };
  }

  cursor += 1;

  while (cursor < text.length) {
    const lineEnd = text.indexOf("\n", cursor);
    const nextCursor = lineEnd === -1 ? text.length : lineEnd + 1;
    const line = text.slice(cursor, lineEnd === -1 ? text.length : lineEnd).replace(/\r$/, "");
    const match = line.match(/^[ \t]{0,3}([`~]+)[ \t]*$/);
    if (match && match[1][0] === marker && match[1].length >= fenceLength) {
      return { endIndex: nextCursor };
    }
    cursor = nextCursor;
  }

  return { endIndex: text.length };
}

function readInlineCodeSpan(text, startIndex) {
  if (text[startIndex] !== "`") {
    return null;
  }

  let fenceLength = 0;
  while (text[startIndex + fenceLength] === "`") {
    fenceLength += 1;
  }

  let cursor = startIndex + fenceLength;
  while (cursor < text.length) {
    const closingIndex = text.indexOf("`".repeat(fenceLength), cursor);
    if (closingIndex === -1) {
      return null;
    }

    let closingLength = 0;
    while (text[closingIndex + closingLength] === "`") {
      closingLength += 1;
    }

    if (closingLength === fenceLength) {
      return { endIndex: closingIndex + fenceLength };
    }

    cursor = closingIndex + closingLength;
  }

  return null;
}

function extractMathSegments(markdown) {
  const segments = [];
  let output = "";
  let index = 0;

  while (index < markdown.length) {
    const fencedCodeBlock = readFencedCodeBlock(markdown, index);
    if (fencedCodeBlock) {
      output += markdown.slice(index, fencedCodeBlock.endIndex);
      index = fencedCodeBlock.endIndex;
      continue;
    }

    const inlineCodeSpan = readInlineCodeSpan(markdown, index);
    if (inlineCodeSpan) {
      output += markdown.slice(index, inlineCodeSpan.endIndex);
      index = inlineCodeSpan.endIndex;
      continue;
    }

    if (markdown.startsWith("$$", index) && !isEscaped(markdown, index)) {
      const closingIndex = findClosingDelimiter(markdown, index + 2, "$$");
      if (closingIndex !== -1) {
        const expression = markdown.slice(index + 2, closingIndex).trim();
        const placeholder = createPlaceholder(BLOCK_PLACEHOLDER_PREFIX, segments.length);
        segments.push({ placeholder, expression, displayMode: true });
        output += `\n\n${placeholder}\n\n`;
        index = closingIndex + 2;
        continue;
      }
    }

    if (markdown[index] === "$" && !markdown.startsWith("$$", index) && !isEscaped(markdown, index)) {
      const closingIndex = findClosingDelimiter(markdown, index + 1, "$");
      if (closingIndex !== -1) {
        const expression = markdown.slice(index + 1, closingIndex).trim();
        if (expression && !/\r|\n/.test(expression)) {
          const placeholder = createPlaceholder(INLINE_PLACEHOLDER_PREFIX, segments.length);
          segments.push({ placeholder, expression, displayMode: false });
          output += placeholder;
          index = closingIndex + 1;
          continue;
        }
      }
    }

    output += markdown[index];
    index += 1;
  }

  return { markdown: output, segments };
}

function createTextNode(text) {
  return document.createTextNode(text);
}

function createElement(tagName, className, textContent = "") {
  const element = document.createElement(tagName);
  if (className) {
    element.className = className;
  }
  if (textContent) {
    element.textContent = textContent;
  }
  return element;
}

function readGroup(expression, startIndex) {
  if (expression[startIndex] === "{") {
    let depth = 1;
    let index = startIndex + 1;
    while (index < expression.length) {
      const character = expression[index];
      if (character === "{" && !isEscaped(expression, index)) {
        depth += 1;
      } else if (character === "}" && !isEscaped(expression, index)) {
        depth -= 1;
        if (depth === 0) {
          return {
            value: expression.slice(startIndex + 1, index),
            nextIndex: index + 1
          };
        }
      }
      index += 1;
    }
    return null;
  }

  if (startIndex >= expression.length) {
    return null;
  }

  return {
    value: expression[startIndex],
    nextIndex: startIndex + 1
  };
}

function parseExpression(expression) {
  const fragment = document.createDocumentFragment();
  let index = 0;

  while (index < expression.length) {
    const character = expression[index];

    if (/\s/.test(character)) {
      fragment.append(createTextNode(character));
      index += 1;
      continue;
    }

    if (character === "\\") {
      const commandMatch = expression.slice(index + 1).match(/^[A-Za-z]+/);
      if (!commandMatch) {
        fragment.append(createTextNode("\\"));
        index += 1;
        continue;
      }

      const command = commandMatch[0];
      index += command.length + 1;

      if (command === "frac") {
        const numerator = readGroup(expression, index);
        if (!numerator) {
          fragment.append(createTextNode("\\frac"));
          continue;
        }
        const denominator = readGroup(expression, numerator.nextIndex);
        if (!denominator) {
          fragment.append(createTextNode("\\frac"));
          index = numerator.nextIndex;
          continue;
        }
        index = denominator.nextIndex;

        const fraction = createElement("span", "math-frac");
        const numeratorNode = createElement("span", "math-frac-num");
        numeratorNode.append(parseExpression(numerator.value));
        const denominatorNode = createElement("span", "math-frac-den");
        denominatorNode.append(parseExpression(denominator.value));
        fraction.append(numeratorNode, denominatorNode);
        fragment.append(fraction);
        continue;
      }

      if (command === "sqrt") {
        const radicand = readGroup(expression, index);
        if (!radicand) {
          fragment.append(createTextNode("√"));
          continue;
        }
        index = radicand.nextIndex;
        const sqrt = createElement("span", "math-sqrt");
        const symbol = createElement("span", "math-sqrt-symbol", "√");
        const content = createElement("span", "math-sqrt-content");
        content.append(parseExpression(radicand.value));
        sqrt.append(symbol, content);
        fragment.append(sqrt);
        continue;
      }

      if (GREEK_LETTERS[command]) {
        fragment.append(createTextNode(GREEK_LETTERS[command]));
        continue;
      }

      if (OPERATOR_SYMBOLS[command]) {
        fragment.append(createTextNode(OPERATOR_SYMBOLS[command]));
        continue;
      }

      fragment.append(createTextNode(`\\${command}`));
      continue;
    }

    if (character === "^" || character === "_") {
      const previousNode = fragment.lastChild;
      const group = readGroup(expression, index + 1);
      if (!previousNode || !group) {
        fragment.append(createTextNode(character));
        index += 1;
        continue;
      }

      index = group.nextIndex;
      const wrapper = createElement("span", "math-script-group");
      wrapper.append(previousNode);
      const script = createElement(character === "^" ? "sup" : "sub", "math-script");
      script.append(parseExpression(group.value));
      wrapper.append(script);
      fragment.append(wrapper);
      continue;
    }

    fragment.append(createTextNode(character));
    index += 1;
  }

  return fragment;
}

function renderMathExpression(expression, displayMode) {
  const wrapper = createElement(displayMode ? "div" : "span", displayMode ? "math-block" : "math-inline");
  wrapper.setAttribute("data-math-source", expression);
  wrapper.append(parseExpression(expression));
  return wrapper;
}

function replacePlaceholderInTextNode(node, segment) {
  const text = node.textContent || "";
  const index = text.indexOf(segment.placeholder);
  if (index === -1) {
    return false;
  }

  const fragment = document.createDocumentFragment();
  const before = text.slice(0, index);
  const after = text.slice(index + segment.placeholder.length);
  if (before) {
    fragment.append(createTextNode(before));
  }
  fragment.append(renderMathExpression(segment.expression, segment.displayMode));
  if (after) {
    fragment.append(createTextNode(after));
  }
  node.replaceWith(fragment);
  return true;
}

function replacePlaceholderParagraph(root, segment) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  let current = walker.nextNode();
  while (current) {
    if (
      current.tagName === "P" &&
      current.childNodes.length === 1 &&
      current.firstChild.nodeType === Node.TEXT_NODE &&
      (current.textContent || "").trim() === segment.placeholder
    ) {
      current.replaceWith(renderMathExpression(segment.expression, true));
      return true;
    }
    current = walker.nextNode();
  }
  return false;
}

function replacePlaceholderText(root, segment) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    if (replacePlaceholderInTextNode(current, segment)) {
      return true;
    }
    current = walker.nextNode();
  }
  return false;
}

export function prepareMarkdownWithMath(markdown) {
  const extracted = extractMathSegments(markdown);
  return {
    markdown: extracted.markdown,
    mathSegments: extracted.segments
  };
}

export function renderMathPlaceholders(root, mathSegments) {
  for (const segment of mathSegments) {
    if (segment.displayMode && replacePlaceholderParagraph(root, segment)) {
      continue;
    }
    replacePlaceholderText(root, segment);
  }
}
