<!-- tags: languages -->

# YAML syntax primer

Core [YAML](https://yaml.org/spec/) syntax and structure.

YAML represents three main data categories:
- mappings = key/value objects
- sequences = lists
- scalars = strings, numbers, booleans, null

## 1. Key-value pairs

The most basic YAML structure is a mapping of keys to values. This is equivalent to an object in [JSON](https://www.json.org/json-en.html).

```yaml
name: Alice
age: 30
active: true
```

Equivalent idea in JSON:

```json
{
 "name": "Alice",
 "age": 30,
 "active": true
}
```

## 2. Indentation matters

YAML uses indentation to express nesting. Structure is determined by whitespace, so indentation depth must be consistent.

```yaml
user:
 name: Alice
 age: 30
```

Use spaces, not tabs.

## 3. Lists

Sequences are written with `-` items at the same indentation level.

```yaml
items:
 - apple
 - banana
 - cherry
```

List of objects:

```yaml
users:
 - name: Alice
   age: 30
 - name: Bob
   age: 25
```

## 4. Nested structures

Mappings and sequences can be nested to represent more complex structures. Indentation level determines parent-child relationships.

```yaml
app:
 name: demo
 database:
  host: localhost
  port: 5432
 features:
  - login
  - search
```

## 5. Strings

Plain scalars are often sufficient for string values. Quoted strings are required when the content could be parsed ambiguously or contains reserved characters.

Unquoted strings usually work:

```yaml
title: Hello world
```

Use quotes when needed:

```yaml
message: "Hello: world"
path: 'C:\temp\file.txt'
```

Quoted strings help when values contain:
- `:`
- `#`
- leading/trailing spaces
- special characters
- words that might be interpreted as booleans/null

## 6. Numbers, booleans, null

YAML supports numeric, boolean, and null scalars directly. Parser behavior can vary across implementations, especially for ambiguous plain values. The exact rules are defined in the [YAML specification](https://yaml.org/spec/).

```yaml
count: 42
price: 19.99
enabled: true
disabled: false
empty_value: null
another_empty: ~
```

Be careful: some parsers are picky about values like `yes`, `no`, `on`, `off`.

Safer:

```yaml
flag: "on"
answer: "yes"
```

## 7. Comments

Comments begin with `#` and continue to the end of the line. They are ignored by parsers and are commonly used for documentation inside configuration files.

```yaml
# this is a comment
name: Alice # inline comment
```

## 8. Multi-line strings

YAML provides block scalar styles for multi-line text. The two most common are folded style and literal style.

### Folded style (`>`)

Folded style converts line breaks into spaces, except where blank lines force preserved breaks.

```yaml
description: >
 This is a long
 sentence split across
 multiple lines.
```

Result:
`This is a long sentence split across multiple lines.`

### Literal style (`|`)

Literal style preserves line breaks exactly. It is commonly used for scripts, certificates, embedded text blocks, and patch content.

```yaml
script: |
 echo "hello"
 echo "world"
```

### Chomping indicators (`|-`, `|+`, `>-`, `>+`)

Block scalar headers can include a chomping indicator after `|` or `>`. This controls what happens to trailing newline characters at the end of the block.

```yaml
patch: |-
 diff --git a/file.txt b/file.txt
 index 1111111..2222222 100644
 --- a/file.txt
 +++ b/file.txt
```

In `patch: |-`:
- `patch` is the key
- `|` means the value is a literal multi-line string
- `-` means strip the final trailing newline

This is commonly used when the exact line structure must be preserved, but no extra newline should be kept at the end of the value.

Common forms:
- `|` = preserve line breaks, keep one final newline
- `|-` = preserve line breaks, strip the final newline
- `|+` = preserve line breaks, keep final newline and trailing blank lines
- `>` = fold most line breaks into spaces, keep one final newline
- `>-` = fold most line breaks into spaces, strip the final newline
- `>+` = fold most line breaks into spaces, keep final newline and trailing blank lines

## 9. Inline forms

Short mappings and sequences can be written in flow style. This is valid YAML. Block style is often easier to maintain in larger files.

```yaml
user: { name: Alice, age: 30 }
colors: [red, green, blue]
```

## 10. Multiple documents

A single YAML file can contain multiple documents separated by `---`. This is common in [Kubernetes](https://kubernetes.io/docs/home/) manifests and other tooling that processes document streams.

```yaml
---
name: doc1
---
name: doc2
```

Sometimes `...` is used to mark the end.

## 11. Kubernetes and Kustomize patterns

YAML syntax stays the same in [Kubernetes](https://kubernetes.io/docs/home/) and [Kustomize](https://kubectl.docs.kubernetes.io/references/kustomize/), but some structures appear frequently enough to be worth recognizing.

### Repeated top-level fields in Kubernetes manifests

Many Kubernetes resources use the same top-level layout.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
 name: web
spec:
 replicas: 2
```

Common fields:
- `apiVersion`: API group and version
- `kind`: resource type
- `metadata`: identifying fields such as `name`, `namespace`, and labels
- `spec`: desired state
- `status`: observed state, usually added by the cluster rather than written by hand

### Labels and selectors

Labels are mappings of string keys to string values. Selectors often need to match those labels exactly.

```yaml
metadata:
 labels:
  app: web
  tier: frontend
spec:
 selector:
  matchLabels:
   app: web
```

This is ordinary nested YAML, but the matching key/value pairs are operationally important in Kubernetes resources.

### Arrays of objects

Kubernetes manifests often contain sequences of mappings.

```yaml
containers:
 - name: web
   image: nginx:1.27
   ports:
    - containerPort: 80
 - name: sidecar
   image: busybox:1.36
```

This pattern appears in `containers`, `env`, `ports`, `volumes`, `volumeMounts`, `rules`, and many other fields.

### Embedded JSON inside YAML

Some tools and annotations store JSON text inside YAML strings.

```yaml
metadata:
 annotations:
  example.com/config: '{"enabled":true,"mode":"safe"}'
```

This is valid because YAML can contain JSON-style text as a string value.

### Block strings for scripts, patches, and configuration fragments

Literal blocks are common when a value contains shell commands, certificates, config fragments, or patch text.

```yaml
data:
 startup.sh: |-
  echo starting
  ./app --port 8080
```

This pattern also appears in ConfigMaps, Secrets after encoding, Helm values, and patch definitions.

### Kustomize patch blocks

Kustomize files often refer to patches either by path or as inline block strings.

```yaml
patches:
 - target:
    kind: Deployment
    name: web
   patch: |-
    - op: replace
      path: /spec/replicas
      value: 3
```

Here `patch` is a YAML string whose content is interpreted later as patch data by Kustomize.

### Quoting values that look like other types

In Kubernetes-related YAML, values that look numeric, boolean, or duration-like are often quoted intentionally because the receiving field expects a string.

```yaml
env:
 - name: FEATURE_FLAG
   value: "true"
 - name: PORT
   value: "8080"
```

Without quotes, YAML may parse these as booleans or numbers instead of strings.

### Resource quantities and special strings

Kubernetes commonly uses string values with units or special formats.

```yaml
resources:
 requests:
  cpu: "250m"
  memory: "128Mi"
```

These are strings, not plain numeric values.

### File names used by Kustomize

Kustomize commonly uses a file named `kustomization.yaml`, though `kustomization.yml` and `Kustomization` also exist in some workflows. The file content is still ordinary YAML.

## 12. Anchors and aliases

Anchors and aliases allow reuse of repeated values or mappings. They are commonly used when the same structure appears multiple times in one document.

```yaml
defaults: &defaults
 retries: 3
 timeout: 30

service1:
 <<: *defaults
 url: https://a.example.com

service2:
 <<: *defaults
 url: https://b.example.com
```

- `&defaults` defines anchor
- `*defaults` references it
- `<<:` merges mappings

## 13. Common mistakes

Most YAML errors are caused by indentation, spacing, or ambiguous scalar values. These issues are syntactically small but can change parsing behavior significantly.

### Bad indentation
```yaml
user:
name: Alice
```

### Mixing tabs and spaces
Use spaces only.

### Missing space after colon
Bad:
```yaml
name:Alice
```

Valid:
```yaml
name: Alice
```

### Unquoted special values
```yaml
status: on
```

May be parsed unexpectedly. Safer:
```yaml
status: "on"
```

## 14. Example config

This example combines mappings, nested mappings, and sequences in a typical application configuration layout.

```yaml
server:
 host: localhost
 port: 8080

database:
 engine: postgres
 host: db.local
 port: 5432
 credentials:
  username: app_user
  password: secret

features:
 - auth
 - metrics
 - caching

logging:
 level: info
 format: json
```

## 15. YAML vs JSON

YAML and JSON can represent similar data structures, but they differ in syntax, readability, and parser behavior.

YAML characteristics:
- indentation-sensitive
- supports comments and multiline text
- allows multiple scalar styles

JSON characteristics:
- no comments
- explicit structural delimiters
- more uniform parser behavior across implementations

## 16. Common rules

These rules reduce parsing errors and improve maintainability in configuration files.

- use 2 spaces per indent
- never use tabs
- quote suspicious strings
- keep nesting shallow when possible
- use `|` for scripts/certificates
- validate YAML with a linter if it matters, for example with [yamllint](https://yamllint.readthedocs.io/)

## Appendix: YAML cheat sheet

The [YAML specification](https://yaml.org/spec/) is the main reference for syntax details.

This appendix keeps the main syntax forms in compact reference format.

### Basic mapping
```yaml
key: value
name: Alice
age: 30
active: true
```

### Nesting
```yaml
user:
 name: Alice
 age: 30
```

### List
```yaml
items:
 - apple
 - banana
 - cherry
```

### List of objects
```yaml
users:
 - name: Alice
   age: 30
 - name: Bob
   age: 25
```

### Inline forms
```yaml
user: { name: Alice, age: 30 }
items: [apple, banana, cherry]
```

### Strings
```yaml
plain: hello
single_quoted: 'hello: world'
double_quoted: "line\nbreak"
```

### Numbers / booleans / null
```yaml
int: 42
float: 3.14
bool_true: true
bool_false: false
nothing: null
also_nothing: ~
```

### Comments
```yaml
# full-line comment
name: Alice # inline comment
```

### Multiline strings
Folded (`>`): newlines become spaces
```yaml
message: >
 this is a long
 line of text
```

Literal (`|`): newlines preserved
```yaml
script: |
 echo hello
 echo world
```

### Multiple documents
```yaml
---
name: first
---
name: second
```

### Anchors and aliases
```yaml
defaults: &defaults
 retries: 3
 timeout: 30

service1:
 <<: *defaults
 url: https://example.com
```

### Common gotchas
```yaml
# use spaces, not tabs

# valid
key: value

# bad
key:value
```

```yaml
# quote ambiguous values
status: "on"
answer: "yes"
version: "1.0"
```

### Typical example
```yaml
app:
 name: demo
 port: 8080
 debug: false

database:
 host: localhost
 port: 5432

features:
 - login
 - search
 - export
```

### Common rules
- use `2` spaces for indentation
- never use tabs
- quote values with `:`, `#`, or ambiguous words like `on`, `yes`, `no`
- use `|` for scripts/certs
- use `>` for wrapped prose

