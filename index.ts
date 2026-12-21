import {mkdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {setTimeout} from 'node:timers/promises';
import {chromium} from 'playwright';
import type {Browser, Page} from 'playwright';
import {Resend} from 'resend';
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
	private browser: Browser | undefined;
	private page: Page | undefined;

	async init() {
		console.log('🚀 Initializing browser...');
		try {
			this.browser = await chromium.launch({
				headless: config.browserHeadless,
				executablePath: config.chromiumExecutablePath,
				slowMo: 1000,
			});
			this.page = await this.browser.newPage();
			console.log('✅ Browser initialization complete');
		} catch (error) {
			console.error('❌ Browser initialization failed:', error);
			throw error;
		}
	}

	async login() {
		console.log('🔐 Logging into Altibox...');

		if (!this.page) throw new Error('Browser not initialized');

		try {
			// Navigate to login page
			await this.page.goto(config.altibox.loginUrl);

			// Wait for login form to load - username button in this case
			await this.page.waitForSelector('input[autocomplete="username"]', {
				timeout: 10_000,
			});

			// Fill in credentials
			await this.page.fill(
				'input[autocomplete="username"]',
				config.altibox.username,
			);
			await this.page.fill(
				'input[autocomplete="current-password"]',
				config.altibox.password,
			);

			// Click login button
			await this.page.click('button[aria-label="login"]');

			// Wait for successful login
			await this.page.waitForURL('**/minesider/**', {timeout: 15_000});

			console.log('✅ Successfully logged in');
		} catch (error) {
			console.error('❌ Login failed:', error);
			throw error;
		}
	}

	async checkForNewInvoice(): Promise<InvoiceInfo | undefined> {
		if (!this.page) throw new Error('Browser not initialized');

		console.log('📄 Navigating to invoice page...');
		await this.page.goto(config.altibox.invoiceUrl);

		// Decline cookies if the Cookiebot dialog shows up
		try {
			await this.page
				.locator('#CybotCookiebotDialogBodyButtonDecline')
				.click({timeout: 10_000});
			console.log('✅ Cookiebot button clicked');
			await setTimeout(3000);
		} catch {
			console.log('✅ No cookie message found');
		}

		console.log('🔍 Checking for new invoices...');

		// Avoid hashed CSS-module class names and component tag names here,
		// Altibox changes them on redeploys. The latest invoice period is the
		// first <dt> shaped like "Oktober 2026".
		const invoiceDateLocator = this.page
			.locator('dt')
			.filter({hasText: /^\s*\p{L}+ \d{4}\s*$/u})
			.first();
		await invoiceDateLocator.waitFor({timeout: 30_000});
		const invoiceDateText = await invoiceDateLocator.textContent();
		const invoiceDate = invoiceDateText?.trim();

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

		const downloadButton = this.page
			.getByRole('button', {name: 'Last ned PDF'})
			.first();
		await downloadButton.waitFor({timeout: 30_000});

		const downloadPromise = this.page.waitForEvent('download', {
			timeout: 60_000,
		});
		await downloadButton.click();
		const download = await downloadPromise;

		const filename =
			download.suggestedFilename() || `invoice-${Date.now()}.pdf`;
		const filepath = path.join(config.downloadDir, filename);
		await download.saveAs(filepath);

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
			await this.page.screenshot({path: filepath, fullPage: true});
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

	async cleanup() {
		console.log('🧹 Cleaning up browser...');
		if (this.browser) {
			await this.browser.close();
		}
	}

	async run() {
		try {
			await this.init();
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
		} finally {
			await this.cleanup();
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
