import {z} from 'zod';

const environmentSchema = z.object({
	NODE_ENV: z.string().optional(),
	BROWSER_HEADLESS: z.stringbool().default(false),
	CHROMIUM_EXECUTABLE_PATH: z.string().optional(),
	ALTIBOX_USERNAME: z.string().min(1),
	ALTIBOX_PASSWORD: z.string().min(1),
	// ALTIBOX_LOGIN_URL: z.url().default('https://www.altibox.no/minesider/login'), // TODO: fix later
	ALTIBOX_LOGIN_URL: z
		.string()
		.default('https://www.altibox.no/minesider/login'),
	ALTIBOX_INVOICE_URL: z
		.string()
		.default('https://www.altibox.no/minesider/konto/faktura'),
	// ALTIBOX_INVOICE_URL: z
	// 	.url() // TODO: fix later
	// 	.default('https://www.altibox.no/minesider/konto/faktura'),
	// VISMA_EMAIL: z.email().min(1), // TODO: fix later
	VISMA_EMAIL: z.string().min(1),
	RESEND_API_KEY: z.string().min(1),
	RESEND_EMAIL_FROM: z.string().min(1),
	DOWNLOAD_DIR: z.string().default('./downloads'),
	DISCORD_WEBHOOK_URL: z.string().optional(),
});
const parsedEnvironment = environmentSchema.parse(process.env);

export default {
	browserHeadless:
		parsedEnvironment.NODE_ENV === 'production' ||
		!Bun.argv.includes('--dev') ||
		parsedEnvironment.BROWSER_HEADLESS,
	chromiumExecutablePath: parsedEnvironment.CHROMIUM_EXECUTABLE_PATH,
	altibox: {
		username: parsedEnvironment.ALTIBOX_USERNAME,
		password: parsedEnvironment.ALTIBOX_PASSWORD,
		loginUrl: parsedEnvironment.ALTIBOX_LOGIN_URL,
		invoiceUrl: parsedEnvironment.ALTIBOX_INVOICE_URL,
	},
	visma: {
		email: parsedEnvironment.VISMA_EMAIL,
	},
	resend: {
		apiKey: parsedEnvironment.RESEND_API_KEY,
		emailFrom: parsedEnvironment.RESEND_EMAIL_FROM,
	},
	downloadDir: parsedEnvironment.DOWNLOAD_DIR,
	discordWebhookUrl: parsedEnvironment.DISCORD_WEBHOOK_URL,
};
