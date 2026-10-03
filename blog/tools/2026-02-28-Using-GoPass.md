<!-- tags: tool, secrets -->

# Using GoPass with Git Bash on Windows

[`gopass`](https://www.gopass.pw/) works on Windows from [Git Bash](https://gitforwindows.org/) with [GPG](https://gnupg.org/documentation/) backed encryption, but the main friction point is usually the passphrase prompt flow. [Gpg4win](https://www.gpg4win.org/) exists as a Windows option, but this setup uses Git Bash with loopback mode instead.

## Setup scope

This setup fits a Windows workstation where:

- `gopass` is run from Git Bash.
- GPG is used for encryption and decryption.
- [`vim`](https://www.vim.org/) is used as the editor.
- passphrase entry is handled in the shell session.
- passphrase entry stays in the shell session.

## Shell configuration

The following Bash settings in `.bashrc` prepare the shell session for `gpg` and `gopass`:

```bash
export EDITOR=vim
export GPG_TTY=$(tty)

gpg-unlock() {
  echo test | gpg --clearsign >/dev/null 2>&1
}

gshow() {
  echo test | gpg --clearsign >/dev/null 2>&1 && gopass show "$@"
}
```

Where:

* `gopass edit` opens entries in [`vim`](https://www.vim.org/), via `EDITOR=vim`.

* `GPG_TTY=$(tty)` binds [GPG](https://gnupg.org/documentation/) to the current terminal. In [Git Bash](https://gitforwindows.org/) this is important because GPG needs to know which terminal session should receive the prompt.

* `gpg-unlock` helper triggers a small signing operation:

    ```bash
    echo test | gpg --clearsign >/dev/null 2>&1
    ```

    If the key is locked, GPG asks for the passphrase. After that, cached credentials can be reused by later `gopass` commands.

* `gshow` helper unlocks GPG first and then runs `gopass show`:

    ```bash
    gshow path/to/secret
    ```

Reading a secret does not require a separate manual unlock step.

## GPG configuration files

### `~/.gnupg/gpg.conf`

```text
pinentry-mode loopback
```

This tells [GPG](https://gnupg.org/documentation/manuals/gnupg/GPG-Esoteric-Options.html) to allow loopback prompting in the shell session.

### `~/.gnupg/gpg-agent.conf`

```text
default-cache-ttl 14400
max-cache-ttl 28800
allow-loopback-pinentry
```

The cache settings keep the passphrase available for a longer session window:

- `default-cache-ttl 14400` keeps the cached passphrase for 4 hours.
- `max-cache-ttl 28800` allows reuse for up to 8 hours.

## Loopback mode use

Loopback mode keeps the prompt flow tied to the shell session and avoids depending on a separate GUI prompt path. The behavior is documented in the [GnuPG pinentry mode options](https://gnupg.org/documentation/manuals/gnupg/GPG-Esoteric-Options.html).

## Initial setup

If a GPG key does not exist yet, create one first:

```bash
gpg --full-generate-key
```

Then initialize the password store as described in the [gopass getting started guide](https://www.gopass.pw/#getting-started):

```bash
gopass init
```

## Common `gopass` commands

Store a new secret:

```bash
gopass insert test1
```

List entries:

```bash
gopass ls
```

Show an entry:

```bash
gopass show test1
```

Show only the secret value:

```bash
gopass show -o test1
```

Copy an entry to the clipboard:

```bash
gopass show -c test1
```

Insert from standard input:

```bash
printf 'mypassword\n' | gopass insert -f test1
```

Edit an entry:

```bash
gopass edit test1
```

Remove an entry:

```bash
gopass rm test1
```

Rename an entry:

```bash
gopass mv test1 test2
```

## Using secrets in shell commands

Read a secret into an environment variable:

```bash
export PASS="$(gopass show -o test1)"
```

If only the first line is needed:

```bash
export PASS="$(gopass show -o test1 | head -n1)"
```

This pattern is useful when a secret entry contains metadata lines after the first value.

## Practical flow in Git Bash

A short working flow looks like this:

1. Open Git Bash.
2. Ensure `~/.bashrc`, `gpg.conf`, and `gpg-agent.conf` contain the required settings.
3. Run `gpg-unlock` once at the start of the session.
4. Use `gopass show`, `gshow`, `gopass edit`, or other store commands as needed.
5. Let the agent cache handle repeated access during the session.

## Notes

- [`gopass`](https://www.gopass.pw/) depends on a working [GPG](https://gnupg.org/documentation/) setup, so most failures are really GPG prompt or agent issues.
- `GPG_TTY=$(tty)` matters in Git Bash sessions.
- Loopback mode is a practical shell-based path for Git Bash sessions on Windows.
- [Gpg4win](https://www.gpg4win.org/) can still be installed on the machine, but it is not part of the active flow here.

