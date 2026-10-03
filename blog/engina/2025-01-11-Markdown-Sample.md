<!-- tags: markdown, engina -->
# Markdown Sample

This post demonstrates the main Markdown elements supported by the blog [renderer](./2025-01-10-Using-Engina-MD.md) as a quick reference. It includes headings, emphasis, lists, links, images, blockquotes, tables, code blocks, inline code, task lists, horizontal rules, and a few HTML details that appear frequently in Markdown documents.

## Paragraphs and emphasis

Markdown is designed to stay readable in plain text while still producing structured HTML. It supports *italic text*, **bold text**, ***bold italic text***, ~~strikethrough~~, and `inline code` in the middle of a sentence.

Links can also be included, such as [the Archive](#archive), [the About page](../about.md), or an external link to [Marked.js](https://marked.js.org/).

---

## Headings

### Level 3 heading

#### Level 4 heading

##### Level 5 heading

###### Level 6 heading

Headings provide structure, and in this blog they also appear in the generated table of contents.

## Lists

### Unordered list

- First bullet item
- Second bullet item
  - Nested bullet item
  - Another nested bullet item
- Third bullet item

### Ordered list

1. Write Markdown
2. Save the file
3. Regenerate the index
4. Reload the page

### Task list

- [x] Add headings
- [x] Add lists
- [x] Add code examples
- [ ] Add even more examples later

## Blockquote

> Markdown is not a replacement for HTML, but it covers many common writing needs.
>
> It is widely used for notes, blog posts, and technical documentation.

## Image

Below is a local image loaded from the blog assets folder.

![Sample image: Lena](./images/lena512color.jpg)

Azure DevOps-style image sizing is also supported:

![Sample image: Lena resized](./images/lena512color.jpg =220x120)

Both width and height can be set with `![Alt](./image.png =500x250)`, or only width with `![Alt](./image.png =500x)`.

## Table

| Feature | Example | Notes |
| --- | --- | --- |
| Emphasis | `**bold**` | Strong emphasis |
| Inline code | `` `const x = 1` `` | For short snippets |
| Link | `[Archive](#archive)` | Can point to SPA pages |
| Image | `![Alt](images/lena512color.jpg)` | Uses relative paths |
| Sized image | `![Alt](images/lena512color.jpg =500x250)` | Azure DevOps-style width/height |
| Sized image width only | `![Alt](images/lena512color.jpg =500x)` | Sets width only |

## Inline code and keyboard-style text

Use `git status` to inspect changes, `python -m http.server 8000` to run a quick local server, and `#archive` to jump to the archive route.

## Minimal math

This blog supports a small built-in math subset.

### Inline math

Inline expressions such as $a^2 + b^2 = c^2$, $x_1 + x_2 + x_3$, $\alpha + \beta \approx \gamma$, and $f(x) = \frac{1}{1 + x^2}$ can be written inside normal paragraphs.

### Block math

$$
\frac{\alpha_1 + \beta^2}{\sqrt{x}} \to \infty
$$

$$
E = mc^2
$$

$$
x_{n+1} = x_n^2 + \frac{1}{2}
$$

### Supported commands

The minimal renderer currently supports:

- Greek letters such as $\alpha$, $\beta$, $\pi$, and $\Omega$
- Fractions such as $\frac{a+b}{c+d}$
- Square roots such as $\sqrt{x_1 + x_2}$
- Superscripts and subscripts such as $x^2$, $x_0$, and $a_{ij}$
- A few operators such as $a \cdot b$, $a \times b$, $x \pm y$, $x \leq y$, $x \geq y$, $x \neq y$, and $x \approx y$

### Escaped dollar signs

Use escaped dollar signs `\$` in normal prose when a literal currency value is needed instead of math, for example \$19.99.

Dollar signs stay literal inside inline code and fenced code blocks, so code examples do not need `\$` only to avoid math parsing.

Inline code example: ``db.series.aggregate([{ $match: { value: { $gte: 10 } } }])``

```javascript
db.series.aggregate([
  { $match: { value: { $gte: 10, $lte: 100 } } },
  { $project: { timestamp: 1, value: 1 } }
]);
```

## Mermaid diagrams

Use a fenced code block with the `mermaid` language name.

```mermaid
flowchart LR
    Start[Open page] --> Auth[Sign in]
    Auth --> Token[Get token]
    Token --> Done[Render content]
```

```mermaid
sequenceDiagram
    participant U as User
    participant B as Browser
    participant A as App
    U->>B: Open site
    B->>A: Request content
    A-->>B: Return rendered page
```

## Code blocks

Fenced code blocks use matching backtick or tilde delimiters. When a fenced example contains another fenced block, the outer fence must be longer than any fence used inside it; `~~~~` also works as an outer fence.

### JavaScript

```javascript
function greet(name) {
  return `Hello, ${name}!`;
}

console.log(greet("Markdown"));
```

### Python

```python
def fibonacci(count: int) -> list[int]:
    values = [0, 1]
    while len(values) < count:
        values.append(values[-1] + values[-2])
    return values[:count]

print(fibonacci(8))
```

### JSON

```json
{
  "title": "Markdown Sample",
  "tags": ["markdown", "sample", "demo"],
  "published": true
}
```

### Bash

```bash
bash code/bash/index.sh
bash code/bash/start.sh
```

## Mixed content

Here is a paragraph followed by a nested list:

- Item one
  1. Nested ordered item
  2. Another nested ordered item
- Item two with **bold text** and `inline code`
- Item three with a link to [Archive](#archive)

## Escaping and literals

If Markdown syntax needs to be shown literally, it can be escaped with `\` characters like this: \*not italic\*, \# not a heading, and \[not a link\](#).

## HTML inside Markdown

<details>
  <summary>Click to expand a small HTML block</summary>

This content is written as HTML inside the Markdown file.
</details>

