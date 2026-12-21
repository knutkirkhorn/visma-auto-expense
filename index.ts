import {mkdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {Resend} from 'resend';
import {downloadInvoice, openBrowser, waitFor} from './browser.ts';
import config from './config.ts';

interface InvoiceInfo {
	filename: string;
	filepath: string;
	date: string;
}

async function sendDiscordMessage(message: string) {
	if (!config.discordWebhookUrl) {
		console.log('❌ Discord webhook URL not set, skipping message');
		return;
	}

	await fetch(config.discordWebhookUrl, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			content: message,
		}),
	});
}

class VismaAutoExpense {
	private page: Bun.WebView | undefined;

	async login() {
		console.log('🔐 Logging into Altibox...');

		if (!this.page) throw new Error('Browser not initialized');

		try {
			const page = this.page;
			await page.navigate(config.altibox.loginUrl);
			if (!config.browserHeadless) await page.cdp('Page.bringToFront');
			// Wait for login form to load - username button in this case
			await page.click('input[autocomplete="username"]', {timeout: 10_000});
			await page.type(config.altibox.username);
			await page.click('input[autocomplete="current-password"]');
			await page.type(config.altibox.password);
			// Click login button
			await page.click('button[aria-label="login"]');

			// Wait for successful login
			await waitFor(
				'Altibox login',
				async () => {
					const pathname = page.loading
						? ''
						: await page.evaluate<string>('location.pathname');
					return pathname.startsWith('/minesider/') &&
						!pathname.startsWith('/minesider/login')
						? pathname
						: undefined;
				},
				15_000,
			);

			console.log('✅ Successfully logged in');
		} catch (error) {
			console.error('❌ Login failed:', error);
			throw error;
		}
	}

	async checkForNewInvoice(): Promise<InvoiceInfo | undefined> {
		if (!this.page) throw new Error('Browser not initialized');

		console.log('📄 Navigating to invoice page...');
		const page = this.page;
		await page.navigate(config.altibox.invoiceUrl);

		// Decline cookies if the Cookiebot dialog shows up
		try {
			await page.click('#CybotCookiebotDialogBodyButtonDecline', {
				timeout: 10_000,
			});
			console.log('✅ Cookiebot button clicked');
		} catch {
			console.log('✅ No cookie message found');
		}

		console.log('🔍 Checking for new invoices...');

		// Altibox changes hashed class names on redeploys, so match the first month and year
		const invoiceDate = await waitFor('invoice period', () =>
			page.evaluate<string | undefined>(String.raw`
				[...document.querySelectorAll('dt')]
					.filter(element => element.checkVisibility())
					.map(element => element.textContent.trim())
					.find(text => /^\p{L}+ \d{4}$/u.test(text))
			`),
		);

		const currentMonth = new Date().toLocaleDateString('nb-NO', {
			month: 'long',
			year: 'numeric',
		});
		console.log(
			`📅 Latest invoice: ${invoiceDate ?? 'unknown'}, current month: ${currentMonth}`,
		);

		if (invoiceDate?.toLowerCase() !== currentMonth.toLowerCase()) {
			console.log('📅 No invoice found for current month');
			return undefined;
		}

		console.log('📄 Found new invoice for current month');

		await waitFor('PDF button', () =>
			page.evaluate<boolean | undefined>(`
			(() => {
				const button = [...document.querySelectorAll('button, [role="button"]')]
					.find(element => element.checkVisibility() &&
						/Last ned PDF/i.test(element.getAttribute('aria-label') || element.innerText));
				if (!button) return;
				button.setAttribute('data-invoice-download', '');
				button.scrollIntoView({block: 'center'});
				return true;
			})()
		`),
		);
		const filepath = await downloadInvoice(page);
		const filename = path.basename(filepath);

		console.log(`💾 Downloaded invoice: ${filename}`);

		return {
			filename,
			filepath,
			date: new Date().toISOString(),
		};
	}

	async saveDebugScreenshot() {
		if (!this.page) return;
		const filepath = path.join(config.downloadDir, `failure-${Date.now()}.png`);
		try {
			const {data} = await this.page.cdp<{data: string}>(
				'Page.captureScreenshot',
				{
					captureBeyondViewport: true,
				},
			);
			await Bun.write(filepath, Buffer.from(data, 'base64'));
			console.log(`📸 Saved failure screenshot: ${filepath}`);
		} catch (error) {
			console.error('❌ Could not save failure screenshot:', error);
		}
	}

	async sendInvoiceToVisma(invoiceInfo: InvoiceInfo) {
		console.log('📧 Sending invoice to Visma...');

		try {
			const attachment = await readFile(invoiceInfo.filepath, 'base64');
			const resend = new Resend(config.resend.apiKey);

			const {error} = await resend.emails.send({
				from: config.resend.emailFrom,
				to: [config.visma.email],
				subject: 'Altibox invoice - Expense',
				html: '<p>Invoice attached</p>',
				attachments: [
					{
						content: attachment,
						filename: invoiceInfo.filename,
					},
				],
			});

			if (error) {
				console.error({error});
				throw error;
			}

			console.log('✅ Invoice email sent successfully');
		} catch (error) {
			console.error('❌ Failed to send email:', error);
			throw error;
		}
	}

	async run() {
		await using resources = new AsyncDisposableStack();
		try {
			this.page = await openBrowser(resources);
			await this.login();

			const invoiceInfo = await this.checkForNewInvoice();

			if (invoiceInfo) {
				await this.sendInvoiceToVisma(invoiceInfo);
				await sendDiscordMessage('✅ Invoice email sent to Visma');
			} else {
				await sendDiscordMessage('📅 No invoice found for current month');
			}
		} catch (error) {
			await this.saveDebugScreenshot();
			const reason = error instanceof Error ? error.message : String(error);
			await sendDiscordMessage(
				`❌ Automation failed: ${reason.split('\n', 1)[0]}`,
			);
			throw error;
		}
	}
}

async function main() {
	console.log('🤖 Starting Visma auto expense...');
	await mkdir(config.downloadDir, {recursive: true});
	const automation = new VismaAutoExpense();
	await automation.run();
	console.log('✅ Automation completed');
}

if (import.meta.main) {
	try {
		await main();
	} catch (error) {
		console.error(error);
		// eslint-disable-next-line unicorn/no-process-exit
		process.exit(1);
	}
}
