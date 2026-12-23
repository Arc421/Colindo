# Security

## Report a flaw privately

Open the [Security tab](https://github.com/Arc421/colindo/security) and click **Report a vulnerability** ([direct link](https://github.com/Arc421/colindo/security/advisories/new)). Please do not open a public issue for a flaw, and never paste a real secret: a made-up one of the same shape is enough.

Say what you did, what happened, your Colindo version and your OS.

## Supported version

Only the latest version. Colindo is in beta.

## What counts as a flaw

For example:

- Colindo runs a command, writes a file or contacts a server that [PRIVACY.md](PRIVACY.md) does not describe;
- the guard before a push prints a secret, or crafted repository content makes it run code;
- crafted input (a command output, a conversation, an image source) makes a hook or a script read or write outside its own folders;
- a secret is stored somewhere PRIVACY.md does not say.

## What is a bug report instead

The guard before a `git push` is a safety net, not a guarantee. A secret it misses under a limit [already listed](docs/how-it-works.md#the-guard-before-a-push) is not a flaw: open a normal [bug report](https://github.com/Arc421/colindo/issues/new?template=bug.yml). A miss that no listed limit explains is welcome there too, with a fake secret.
