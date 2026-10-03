#!/usr/bin/env bash
set -euo pipefail

shopt -s extglob
export LC_ALL=C

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
BLOG_DIR="$ROOT_DIR/blog"
ROWS_FILE="$(mktemp)"
JSON_FILE="$(mktemp)"
ARCHIVE_FILE="$(mktemp)"
RSS_FILE="$(mktemp)"
ATOM_FILE="$(mktemp)"
trap 'rm -f -- "$ROWS_FILE" "$JSON_FILE" "$ARCHIVE_FILE" "$RSS_FILE" "$ATOM_FILE"' EXIT

mkdir -p -- "$BLOG_DIR"

trim() {
  local value=$1
  value="${value##+([[:space:]])}"
  value="${value%%+([[:space:]])}"
  printf '%s' "$value"
}

valid_date() {
  local year=$1 month=$2 day=$3
  local year_number=$((10#$year))
  local month_number=$((10#$month))
  local day_number=$((10#$day))
  local max_day

  ((year_number >= 1 && month_number >= 1 && month_number <= 12 && day_number >= 1)) || return 1
  case "$month_number" in
    4|6|9|11) max_day=30 ;;
    2)
      max_day=28
      if ((year_number % 400 == 0 || (year_number % 4 == 0 && year_number % 100 != 0))); then
        max_day=29
      fi
      ;;
    *) max_day=31 ;;
  esac
  ((day_number <= max_day))
}

json_escape() {
  local value=$1
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  value="${value//$'\t'/\\t}"
  value="${value//$'\r'/\\r}"
  printf '%s' "$value"
}

xml_escape() {
  local value=$1
  value="${value//&/&amp;}"
  value="${value//</&lt;}"
  value="${value//>/&gt;}"
  value="${value//\"/&quot;}"
  value="${value//\' /&apos;}"
  printf '%s' "$value"
}

url_encode_path() {
  local input=$1 output="" character hex index
  for ((index = 0; index < ${#input}; index++)); do
    character=${input:index:1}
    case "$character" in
      [a-zA-Z0-9._~/-]) output+="$character" ;;
      *)
        printf -v hex '%02X' "'$character"
        output+="%$hex"
        ;;
    esac
  done
  printf '%s' "$output"
}

markdown_escape() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/\[/\\[/g; s/\]/\\]/g; s/\*/\\*/g; s/_/\\_/g; s/`/\\`/g'
}

path_stays_in_blog() {
  local path=$1 component depth=0
  local -a components
  IFS='/' read -r -a components <<< "$path"
  for component in "${components[@]}"; do
    case "$component" in
      ""|.) ;;
      ..)
        depth=$((depth - 1))
        if ((depth < 0)); then
          return 1
        fi
        ;;
      *) depth=$((depth + 1)) ;;
    esac
  done
  return 0
}

warn_escaping_links() {
  local file=$1 relative=${2%/*} match target path

  grep -q '](' "$file" 2>/dev/null || return 0
  [[ "$relative" == "$2" ]] && relative=""

  while IFS= read -r match; do
    target=${match#*\(}
    target=${target%\)}
    if [[ "$target" == "<"*">"* ]]; then
      target=${target#<}
      target=${target%%>*}
    else
      target=${target%%[[:space:]]*}
    fi
    [[ -z "$target" || "$target" == \#* ]] && continue
    [[ "$target" == //* || "$target" =~ ^[A-Za-z][A-Za-z0-9+.-]*: ]] && continue

    if [[ "$target" == /* ]]; then
      target=${target%%\#*}
      target=${target%%\?*}
      if [[ "$target" != /blog/* ]]; then
        printf 'Warning: link escapes blog/: %s -> %s\n' "$2" "$target" >&2
      fi
      continue
    fi

    target=${target%%\#*}
    target=${target%%\?*}
    if [[ "$target" =~ (%2[eE]|%2[fF]|%5[cC]) ]]; then
      printf 'Warning: encoded path separators or dot segments need review: %s -> %s\n' "$2" "$target" >&2
      continue
    fi

    [[ "$target" == *\\* ]] && {
      printf 'Warning: backslash in relative link; check that it stays in blog/: %s -> %s\n' "$2" "$target" >&2
      continue
    }
    path="$relative/$target"

    if ! path_stays_in_blog "$path"; then
      printf 'Warning: relative link escapes blog/: %s -> %s\n' "$2" "$target" >&2
    fi
  done < <(grep -Eo '!?\[[^]]*\]\([^)]*\)' "$file" 2>/dev/null || true)
}

while IFS= read -r -d '' file; do
  relative=${file#"$BLOG_DIR"/}
  filename=${relative##*/}

  IFS='/' read -r -a path_parts <<< "$relative"
  skip_private=false
  for path_part in "${path_parts[@]}"; do
    if [[ "$path_part" == _* ]]; then
      skip_private=true
      break
    fi
  done
  [[ "$skip_private" == true ]] && continue

  [[ "$relative" == "index.md" || "$relative" == "about.md" || "$relative" == "cover.md" ]] && continue
  if [[ ! "$filename" =~ ^([0-9]{4})-([0-9]{2})-([0-9]{2})-(.+)\.md$ ]]; then
    continue
  fi

  year=${BASH_REMATCH[1]}
  month=${BASH_REMATCH[2]}
  day=${BASH_REMATCH[3]}
  if ! valid_date "$year" "$month" "$day"; then
    printf 'Warning: skipping Markdown file with an invalid date: %s\n' "$relative" >&2
    continue
  fi
  if [[ "$relative" == *$'\t'* || "$relative" == *$'\r'* || "$relative" == *$'\n'* ]]; then
    printf 'Warning: skipping Markdown file with control characters in its path: %s\n' "$relative" >&2
    continue
  fi

  fallback_title=${filename%.md}
  fallback_title=${fallback_title#"$year-$month-$day-"}
  fallback_title=${fallback_title//-/ }
  fallback_title=${fallback_title//_/ }
  title=$fallback_title
  tag_values=()
  title_found=false
  tags_found=false
  line_number=0

  while IFS= read -r line || [[ -n "$line" ]]; do
    line_number=$((line_number + 1))
    ((line_number > 5)) && break

    if [[ "$title_found" == false && "$line" =~ ^#[[:space:]]+[^#] ]]; then
      title=$(trim "${line#\#}")
      title_found=true
    fi

    if [[ "$tags_found" == false && "$line" == *'<!-- tags:'*'-->'* ]]; then
      tags_found=true
      raw_tags=${line#*'<!-- tags:'}
      raw_tags=${raw_tags%%'-->'*}
      IFS=',' read -r -a parsed_tags <<< "$raw_tags"
      for tag in "${parsed_tags[@]}"; do
        tag=$(trim "${tag//$'\t'/ }")
        [[ -n "$tag" ]] && tag_values+=("$tag")
      done
    fi
  done < "$file"

  title=$(trim "${title//$'\t'/ }")
  if [[ -z "$title" ]]; then
    printf 'Warning: skipping Markdown file with an empty title: %s\n' "$relative" >&2
    continue
  fi
  if [[ "$title" == *$'\r'* || "$title" == *$'\n'* ]]; then
    printf 'Warning: skipping Markdown file with control characters in its title: %s\n' "$relative" >&2
    continue
  fi

  tags_text=""
  for tag in "${tag_values[@]}"; do
    if [[ "$tag" == *','* || "$tag" == *$'\r'* || "$tag" == *$'\n'* ]]; then
      printf 'Warning: skipping invalid tag in %s: %s\n' "$relative" "$tag" >&2
      continue
    fi
    if [[ -n "$tags_text" ]]; then
      tags_text+=","
    fi
    tags_text+="$tag"
  done

  printf '%s\t%s\t%s\t%s\n' "$year-$month-$day" "$relative" "$title" "$tags_text" >> "$ROWS_FILE"
  warn_escaping_links "$file" "$relative"
done < <(find "$BLOG_DIR" -type f -name '*.md' -print0)

sorted_rows="$(LC_ALL=C sort -t $'\t' -k1,1r -k2,2 "$ROWS_FILE")"
printf '[\n' > "$JSON_FILE"
printf '# Blog archive\n\n' > "$ARCHIVE_FILE"
if [[ -z "$sorted_rows" ]]; then
  printf 'No blog posts have been added yet.\n' >> "$ARCHIVE_FILE"
fi

blog_url=""
blog_name="Blog"
if [[ -f "$ROOT_DIR/config.json" ]]; then
  blog_name=$(sed -n 's/.*"blogName"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT_DIR/config.json" | head -n 1)
  blog_url=$(sed -n 's/.*"blogUrl"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT_DIR/config.json" | head -n 1)
fi
[[ -n "$blog_name" ]] || blog_name="Blog"
blog_url=$(trim "$blog_url")
if [[ -z "$blog_url" ]]; then
  printf 'Warning: config.json blogUrl is missing; skipping RSS and Atom generation\n' >&2
fi

first_post=true
current_year=""
current_month=""
while IFS=$'\t' read -r date path title tags_text; do
  [[ -z "$date" ]] && continue

  if [[ "$first_post" == false ]]; then
    printf ',\n' >> "$JSON_FILE"
  fi
  first_post=false

  escaped_path=$(json_escape "$path")
  escaped_title=$(json_escape "$title")
  printf '  {"path":"%s","title":"%s","date":"%s","tags":[' "$escaped_path" "$escaped_title" "$date" >> "$JSON_FILE"

  first_tag=true
  if [[ -n "$tags_text" ]]; then
    IFS=',' read -r -a tags <<< "$tags_text"
    for tag in "${tags[@]}"; do
      escaped_tag=$(json_escape "$tag")
      if [[ "$first_tag" == false ]]; then
        printf ',' >> "$JSON_FILE"
      fi
      first_tag=false
      printf '"%s"' "$escaped_tag" >> "$JSON_FILE"
    done
  fi
  printf ']}' >> "$JSON_FILE"

  year=${date:0:4}
  month=${date:5:2}
  if [[ "$year" != "$current_year" ]]; then
    current_year=$year
    current_month=""
    printf '\n## %s\n' "$year" >> "$ARCHIVE_FILE"
  fi
  if [[ "$month" != "$current_month" ]]; then
    current_month=$month
    case "$month" in
      01) month_name=January ;;
      02) month_name=February ;;
      03) month_name=March ;;
      04) month_name=April ;;
      05) month_name=May ;;
      06) month_name=June ;;
      07) month_name=July ;;
      08) month_name=August ;;
      09) month_name=September ;;
      10) month_name=October ;;
      11) month_name=November ;;
      12) month_name=December ;;
    esac
    printf '\n### %s\n\n' "$month_name" >> "$ARCHIVE_FILE"
  fi
  encoded_path=$(url_encode_path "$path")
  escaped_markdown_title=$(markdown_escape "$title")
  printf -- '- %s - [%s](<%s>)\n' "$date" "$escaped_markdown_title" "$encoded_path" >> "$ARCHIVE_FILE"
done <<< "$sorted_rows"

if [[ "$first_post" == false ]]; then
  printf '\n'
fi
printf ']\n' >> "$JSON_FILE"

if [[ -n "$blog_url" ]]; then
  blog_url=${blog_url%/}
  generated_at=$(date -u +"%Y-%m-%dT00:00:00Z")
  escaped_blog_name=$(xml_escape "$blog_name")
  escaped_blog_url=$(xml_escape "$blog_url")

  printf '<?xml version="1.0" encoding="UTF-8"?>\n' > "$RSS_FILE"
  printf '<rss version="2.0">\n<channel>\n' >> "$RSS_FILE"
  printf '  <title>%s</title>\n' "$escaped_blog_name" >> "$RSS_FILE"
  printf '  <link>%s/</link>\n' "$escaped_blog_url" >> "$RSS_FILE"
  printf '  <description>%s latest posts</description>\n' "$escaped_blog_name" >> "$RSS_FILE"
  printf '  <lastBuildDate>%s</lastBuildDate>\n' "$(LC_ALL=C date -u -d "$generated_at" "+%a, %d %b %Y %H:%M:%S UTC" 2>/dev/null || date -u "+%a, %d %b %Y %H:%M:%S UTC")" >> "$RSS_FILE"

  printf '<?xml version="1.0" encoding="UTF-8"?>\n' > "$ATOM_FILE"
  printf '<feed xmlns="http://www.w3.org/2005/Atom">\n' >> "$ATOM_FILE"
  printf '  <title>%s</title>\n' "$escaped_blog_name" >> "$ATOM_FILE"
  printf '  <id>%s/</id>\n' "$escaped_blog_url" >> "$ATOM_FILE"
  printf '  <link href="%s/" rel="alternate" />\n' "$escaped_blog_url" >> "$ATOM_FILE"
  printf '  <link href="%s/blog/atom.xml" rel="self" />\n' "$escaped_blog_url" >> "$ATOM_FILE"
  printf '  <updated>%s</updated>\n' "$generated_at" >> "$ATOM_FILE"

  feed_count=0
  while IFS=$'\t' read -r date path title tags_text; do
    [[ -z "$date" ]] && continue
    encoded_path=$(url_encode_path "$path")
    post_url="$blog_url/#blog/$encoded_path"
    escaped_post_url=$(xml_escape "$post_url")
    escaped_title=$(xml_escape "$title")
    post_updated="${date}T00:00:00Z"

    if ((feed_count < 5)); then
      printf '  <item>\n' >> "$RSS_FILE"
      printf '    <title>%s</title>\n' "$escaped_title" >> "$RSS_FILE"
      printf '    <link>%s</link>\n' "$escaped_post_url" >> "$RSS_FILE"
      printf '    <guid>%s</guid>\n' "$escaped_post_url" >> "$RSS_FILE"
      printf '    <pubDate>%s</pubDate>\n' "$(LC_ALL=C date -u -d "$date" "+%a, %d %b %Y 00:00:00 UTC" 2>/dev/null || date -u "+%a, %d %b %Y 00:00:00 UTC")" >> "$RSS_FILE"
      printf '  </item>\n' >> "$RSS_FILE"

      printf '  <entry>\n' >> "$ATOM_FILE"
      printf '    <title>%s</title>\n' "$escaped_title" >> "$ATOM_FILE"
      printf '    <id>%s</id>\n' "$escaped_post_url" >> "$ATOM_FILE"
      printf '    <link href="%s" />\n' "$escaped_post_url" >> "$ATOM_FILE"
      printf '    <updated>%s</updated>\n' "$post_updated" >> "$ATOM_FILE"
      printf '  </entry>\n' >> "$ATOM_FILE"

      feed_count=$((feed_count + 1))
    fi
  done <<< "$sorted_rows"

  printf '</channel>\n</rss>\n' >> "$RSS_FILE"
  printf '</feed>\n' >> "$ATOM_FILE"
fi

mv -- "$JSON_FILE" "$BLOG_DIR/index.json"
mv -- "$ARCHIVE_FILE" "$BLOG_DIR/index.md"
if [[ -n "$blog_url" ]]; then
  mv -- "$RSS_FILE" "$BLOG_DIR/rss.xml"
  mv -- "$ATOM_FILE" "$BLOG_DIR/atom.xml"
  rm -f -- "$ROOT_DIR/sitemap.xml"
  printf 'Generated blog/index.json, blog/index.md, blog/rss.xml, and blog/atom.xml\n'
else
  printf 'Generated blog/index.json and blog/index.md\n'
fi
