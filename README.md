# Visma Auto Expense

> Check for new Altibox invoice and send to Visma for expense processing

## Features

- 🤖 Automated browser login to Altibox
- 📄 Automatic invoice detection and download
- 📧 Email forwarding to Visma

## Usage

### Environment variables

Copy [.env.example](.env.example) to `.env` and fill in the required values.
Both `bun start` and the standalone executable load `.env` from the current
working directory. Escape literal dollar signs as `\$` in Bun's `.env` file.
For Docker's `--env-file`, use unquoted values with literal `$` characters.

### Run from source

Use Bun 1.5.0 and an installed Chrome, Chromium or Edge browser.
The automation uses Bun's experimental [WebView](https://bun.com/docs/runtime/webview)
with the Chrome backend. Set `CHROMIUM_EXECUTABLE_PATH` if needed.

```sh
bun ci
bun start
```

### Standalone executable

After installing dependencies, build for the current platform with Bun's
experimental AOT compiler. Run the executable from the directory containing
`.env` or set the variables in your shell. The build does not embed credentials.

```sh
bun run build:aot
./bin/visma-auto-expense
```

On Windows the filename ends in `.exe`. The executable uses the same
installed browser as `bun start`.

### With Docker

The image includes Chromium and the compiled executable. It excludes `.env`
and downloaded invoices. Pass credentials at runtime.

```bash
# Build the image
docker build -t visma-auto-expense .

# Run the container
docker run --rm --env-file .env visma-auto-expense
```

### Schedule the cronjob

```bash
crontab -e
```

This example runs at 16:37 on the 15th of every month and appends logs to a file.

```sh
37 16 15 * * docker run --rm --env-file /home/knut/visma-auto-expense/.env visma-auto-expense >> /home/knut/visma-auto-expense/logs.txt
```

## Development

Use `bun run dev` to watch the automation in a separate browser window
with a temporary profile. This still runs the full workflow, including
email delivery. Set `BROWSER_HEADLESS=true` to hide the window in dev mode.
`bun start` and production runs (`NODE_ENV=production`) always run headless.

Run `bun run lint`, `bun fmt --check`, `bun check` and `bun test`. Use `bun fmt`
to format files. The tests launch headless Chromium against local Altibox,
Resend and Discord fixtures. They need no credentials.

To test the compiled executable as CI does, build it first and run
`AOT_BINARY=./bin/visma-auto-expense bun test` in a POSIX shell.
