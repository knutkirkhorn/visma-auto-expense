# Visma Auto Expense

> Check for new Altibox invoice and send to Visma for expense processing

## Features

- 🤖 Automated browser login to Altibox
- 📄 Automatic invoice detection and download
- 📧 Email forwarding to Visma

## Usage

### Environment variables

Copy [.env.example](.env.example) to `.env` and fill in the required values.
Leave values unquoted when using Docker's `--env-file`.

### Run from source

Use Bun 1.5.0. Bun loads `.env` automatically when running from source.

```sh
bun ci
bunx playwright install chromium
bun start
```

### Standalone executable

After installing dependencies, build for the current platform with Bun's
experimental AOT compiler. Set the environment variables in your shell before
running the executable. It does not load `.env` automatically.

```sh
bun run build:aot
./bin/visma-auto-expense
```

On Windows the filename ends in `.exe`. The executable includes Playwright
and still needs Chromium. Use the browser installed above or set
`CHROMIUM_EXECUTABLE_PATH` to a local Chromium executable.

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

Run `bun run lint`, `bun fmt --check`, `bun check` and `bun test`. Use `bun fmt`
to format files. The tests launch headless Chromium against local Altibox,
Resend and Discord fixtures. They need no credentials.

To test the compiled executable as CI does, build it first and run
`AOT_BINARY=./bin/visma-auto-expense bun test` in a POSIX shell.
