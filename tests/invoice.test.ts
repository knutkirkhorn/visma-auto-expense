import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {expect, test} from 'bun:test';

const pdf = '%PDF-1.4\nTest invoice';

function html(body: string) {
	return new Response(body, {
		headers: {'Content-Type': 'text/html; charset=utf-8'},
	});
}

async function runAutomation(period: string, flags: string[] = []) {
	const emails: unknown[] = [];
	const messages: unknown[] = [];
	let userAgent = '';
	using server = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		routes: {
			'/minesider/login': () =>
				html(
					`<script>setTimeout(() => location.replace('/sign-in'), 250)</script>`,
				),
			'/sign-in': () =>
				html(`<form action="/callback">
				<input autocomplete="username" required>
				<input type="password" autocomplete="current-password" required>
				<button aria-label="login">Login</button>
			</form>`),
			'/callback': () =>
				html(
					`<script>setTimeout(() => location.replace('/minesider/home'), 250)</script>`,
				),
			'/minesider/home': request => {
				userAgent = request.headers.get('user-agent') ?? '';
				return html('Logged in');
			},
			'/invoices': () =>
				html(`
				<button id="CybotCookiebotDialogBodyButtonDecline">Decline</button>
				<dl><dt>Periode</dt><dt hidden>Oktober 2019</dt><dt id="period"></dt></dl>
				<script>setTimeout(() => document.querySelector('#period').textContent = '${period}', 300)</script>
				<a role="button" href="/invoice.pdf" download aria-label="Last ned PDF">PDF</a>`),
			'/invoice.pdf': () =>
				new Response(pdf, {headers: {'Content-Type': 'application/pdf'}}),
			'/emails': async request => {
				emails.push(await request.json());
				return Response.json({id: 'test'});
			},
			'/discord': async request => {
				messages.push(await request.json());
				return new Response(undefined, {status: 204});
			},
		},
	});
	const url = server.url.origin;
	const directory = await mkdtemp(path.join(tmpdir(), 'visma-test-'));
	try {
		// Require the child to load the sender from its own .env
		const environment = {...process.env};
		delete environment.RESEND_EMAIL_FROM;
		await Bun.write(
			path.join(directory, '.env'),
			'RESEND_EMAIL_FROM=sender@example.com\n',
		);
		const command = process.env.AOT_BINARY
			? [path.resolve(process.env.AOT_BINARY)]
			: [process.execPath, path.resolve('index.ts')];
		const child = Bun.spawn([...command, ...flags], {
			cwd: directory,
			env: {
				...environment,
				NODE_ENV: 'production',
				BROWSER_HEADLESS: 'false',
				ALTIBOX_USERNAME: 'user',
				ALTIBOX_PASSWORD: 'password',
				ALTIBOX_LOGIN_URL: `${url}/minesider/login`,
				ALTIBOX_INVOICE_URL: `${url}/invoices`,
				VISMA_EMAIL: 'visma@example.com',
				RESEND_API_KEY: 'test',
				RESEND_BASE_URL: url,
				DISCORD_WEBHOOK_URL: `${url}/discord`,
				DOWNLOAD_DIR: directory,
			},
			stdout: 'inherit',
			stderr: 'inherit',
		});
		expect(await child.exited).toBe(0);
		return {emails, messages, userAgent};
	} finally {
		await rm(directory, {recursive: true, force: true});
	}
}

test('forwards the current invoice as a PDF and reports success', async () => {
	const period = new Date().toLocaleDateString('nb-NO', {
		month: 'long',
		year: 'numeric',
	});
	const {emails, messages} = await runAutomation(period);
	expect(emails).toMatchObject([
		{
			from: 'sender@example.com',
			to: ['visma@example.com'],
			attachments: [
				{filename: 'invoice.pdf', content: Buffer.from(pdf).toString('base64')},
			],
		},
	]);
	expect(messages).toEqual([{content: '✅ Invoice email sent to Visma'}]);
}, 60_000);

test('skips an older invoice', async () => {
	const {emails, messages} = await runAutomation('Oktober 2020');
	expect(emails).toEqual([]);
	expect(messages).toEqual([
		{content: '📅 No invoice found for current month'},
	]);
}, 60_000);

test('keeps production headless even with --dev and BROWSER_HEADLESS=false', async () => {
	const {userAgent} = await runAutomation('Oktober 2020', ['--dev']);
	expect(userAgent).toContain('HeadlessChrome');
}, 60_000);
