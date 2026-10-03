<!-- tags: engina -->
# Using Engina-MD

This is a short getting-started guide for **Engina-MD**, the software that is used to render this web site.

> Engina-MD is a lightweight static Markdown blog. Posts are written as `.md` files inside the `blog/` folder, the index is regenerated (`bash`), and the site is opened as a *single-page application (SPA)* in a web browser.

## 1. Create a post

Create a Markdown file under `blog/` with a filename like:

```text
2026-12-03-my-first-post.md
```

The `YYYY-MM-DD-` date in the filename is required and it is used for sorting and for the Archive page.

## 2. Add a title

Near the top of the file, add a first-level heading:

```markdown
# My First Post
```

Within the first few lines, this heading becomes the post title shown by the blog.

## 3. Optionally add tags

Tags can be added near the top of the file like this:

```html
<!-- tags: notes, example, getting-started -->
```

Tags are used by Search and tag filters.

## 4. Write content in Markdown

Normal Markdown features can be used, such as:

- headings
- paragraphs
- bold and italic text
- lists
- links
- images
- tables
- code blocks
- Mermaid diagrams with fenced `mermaid` blocks
- YouTube embeds with `<iframe>`

For a full example, see [Markdown Sample](./2025-01-11-Markdown-Sample.md).

## 5. Add images and local files

Images and other files can stay inside `blog/` and be linked with relative paths.

The sub-folder structure under `blog/` does not matter. Posts, images, and other local files can live in any nested folder as long as they stay inside `blog/`.

Example:

```markdown
![Example image](./images/lena512color.jpg)
```

Keep local assets inside the `blog/` folder so they work correctly in the site.

A YouTube video can also be embedded with an iframe like this:

```html
<iframe width="560" height="315" src="https://www.youtube.com/embed/VIDEO_ID" title="YouTube video player" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
```

Replace `VIDEO_ID` with the YouTube video ID.

Only YouTube embed URLs are allowed for iframes. The site CSP also allows the related YouTube media domains needed for playback. The selected video must allow embedding; if it does not, YouTube will show that the video is unavailable in the embedded player.

<iframe width="560" height="315" src="https://www.youtube.com/embed/SYyvx6GE2UI?si=G6duqnaNbw45Bk6N" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>

## 6. Regenerate the blog index

After adding or renaming posts, run in `bash` (Git Bash):

```bash
bash code/bash/index.sh
```

This updates the generated archive files used by the app.

If `config.json` defines `blogUrl`, the same command also regenerates:

- `blog/rss.xml`
- `blog/atom.xml`

These feeds include the latest five public posts.

## 7. Private drafts

To keep notes or drafts out of the generated blog, start the file or folder name with `_`.

Examples:

```text
blog/_drafts/
blog/notes/_private/
blog/_2026-12-10-work-in-progress.md
```

Files and folders with `_` at the start are excluded from generated indexes and feeds.

## 8. Start the local server

To preview the site locally (needs `python`), run:

```bash
bash code/bash/start.sh
```

Then open `http://127.0.0.1:8001/` in your browser.

## 9. Configure VS Code tasks

The repository scripts can also be exposed as VS Code tasks. To show `commit.sh` and `push.sh` as build tasks, add entries like these to `.vscode/tasks.json`:

```json
{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "build: commit",
      "type": "process",
      "command": "bash",
      "args": [
        "-lc",
        "./code/bash/commit.sh"
      ],
      "options": {
        "cwd": "${workspaceFolder}"
      },
      "problemMatcher": [],
      "group": {
        "kind": "build",
        "isDefault": true
      },
      "windows": {
        "command": "C:\\Program Files\\Git\\bin\\bash.exe"
      }
    },
    {
      "label": "build: push",
      "type": "process",
      "command": "bash",
      "args": [
        "-lc",
        "./code/bash/push.sh"
      ],
      "options": {
        "cwd": "${workspaceFolder}"
      },
      "problemMatcher": [],
      "group": "build",
      "windows": {
        "command": "C:\\Program Files\\Git\\bin\\bash.exe"
      }
    }
  ]
}
```

Both tasks run Git Bash from the workspace root and call the repository scripts directly. After this file is saved, VS Code shows these entries in **Tasks: Run Task** and in the build-task list.

To open the task picker with a keyboard shortcut, add this entry to `keybindings.json`:

```json
{
  "key": "ctrl+shift+t",
  "command": "workbench.action.tasks.runTask"
}
```

This shortcut opens the task list and allows `build: commit`, `build: push`, and the other configured tasks to be selected from the keyboard.

## 10. Open the site

The site provides:

- **Home** — shows `blog/cover.md` when that file exists; otherwise it shows the newest dated post
- **Archive** — lists dated posts and also includes `blog/cover.md` as a standalone page when present
- **Search** — filters by title and tags and also includes `blog/cover.md` when present

If `blog/about.md` exists, it is shown as a standalone About page and is not included in Archive or Search.

If `blog/cover.md` exists, it is used as the Home page. It does not need a date-based filename, date, or tags. If it contains `<!-- last -->`, the app replaces that marker with a section linking to up to five latest dated posts.

## 11. YouTube embed Hints

- Use the embed form `https://www.youtube.com/embed/VIDEO_ID`.
- A normal watch URL such as `https://www.youtube.com/watch?v=...` is not the same as an embed URL.
- If the player says the video is unavailable, the video likely does not allow embedding.
- If needed, test the same embed in a normal browser outside the editor.

## 12. Useful tips

- Use dated filenames for normal posts.
- Keep links and images relative to the current Markdown file.
- Regenerate the index after changing titles, tags, filenames, or adding new posts.
- Reload the browser after edits.

## 13. Next steps

After the first post works, the next steps can include:

- organize posts into subfolders
- add images beside posts
- create an `about.md` page for standalone About content
- create a `cover.md` page for a custom Home page
- customize `config.json` with your blog name and description

