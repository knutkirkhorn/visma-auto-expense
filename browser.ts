import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import config from './config.ts';

export async function waitFor<T>(
	description: string,
	check: () => Promise<T | undefined>,
	timeout = 30_000,
): Promise<T> {
	const deadline = Date.now() + timeout;
	while (Date.now() < deadline) {
		const result = await check();
		if (result !== undefined && result !== null) return result;
		await Bun.sleep(100);
	}
	throw new Error(`Timed out waiting for ${description}`);
}

const navigationErrors = new Set([
	'Inspected target navigated or closed',
	'Not attached to an active page',
	'Execution context was destroyed',
]);

export async function waitForPage(
	page: Bun.WebView,
	description: string,
	condition: string,
	timeout = 15_000,
) {
	// A redirect can replace the document while WebView evaluates the condition
	await waitFor(
		description,
		async () => {
			let isReady = false;
			try {
				isReady = !page.loading && (await page.evaluate<boolean>(condition));
			} catch (error) {
				if (!(error instanceof Error) || !navigationErrors.has(error.message)) {
					throw error;
				}
			}
			return isReady || undefined;
		},
		timeout,
	);
}

function findChrome() {
	if (config.chromiumExecutablePath) return config.chromiumExecutablePath;
	const candidates = [
		'google-chrome',
		'chromium',
		'chromium-browser',
		'microsoft-edge',
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
		'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
	];
	if (process.platform === 'win32') {
		for (const root of [
			process.env.ProgramFiles,
			process.env['ProgramFiles(x86)'],
			process.env.LOCALAPPDATA,
		]) {
			if (root)
				candidates.push(
					path.join(root, 'Google/Chrome/Application/chrome.exe'),
					path.join(root, 'Microsoft/Edge/Application/msedge.exe'),
				);
		}
	}
	for (const candidate of candidates) {
		const executable = Bun.which(candidate);
		if (executable) return executable;
	}
	throw new Error('Set CHROMIUM_EXECUTABLE_PATH to run a visible browser');
}

async function launchVisibleChrome(resources: AsyncDisposableStack) {
	const profile = await mkdtemp(path.join(tmpdir(), 'visma-chrome-'));
	resources.defer(() =>
		rm(profile, {recursive: true, force: true, maxRetries: 5}),
	);
	const chrome = Bun.spawn(
		[
			findChrome(),
			`--user-data-dir=${profile}`,
			'--remote-debugging-port=0',
			'--no-first-run',
			'--no-default-browser-check',
			'--disable-backgrounding-occluded-windows',
			'--disable-renderer-backgrounding',
			'about:blank',
		],
		{stderr: 'ignore'},
	);
	resources.defer(async () => {
		chrome.kill();
		await chrome.exited;
	});

	// Chrome publishes its ephemeral loopback port and WebSocket path here
	const endpoint = Bun.file(path.join(profile, 'DevToolsActivePort'));
	return waitFor(
		'Chrome to start',
		async () => {
			if (chrome.exitCode !== null)
				throw new Error('Chrome exited during startup');
			const contents = (await endpoint.exists()) ? await endpoint.text() : '';
			const [port, target] = contents.split(/\r?\n/, 2);
			return port && target ? `ws://127.0.0.1:${port}${target}` : undefined;
		},
		10_000,
	);
}

export async function openBrowser(resources: AsyncDisposableStack) {
	// WebView can launch only headless browsers, but can attach to a visible one
	const backend: Bun.WebView.Backend = config.browserHeadless
		? {type: 'chrome', url: false, path: config.chromiumExecutablePath}
		: {type: 'chrome', url: await launchVisibleChrome(resources)};
	const page = resources.use(
		new Bun.WebView({backend, width: 1280, height: 720}),
	);
	// WebView navigation has no built-in timeout
	const timeout = setTimeout(() => page.close(), 180_000);
	resources.defer(() => clearTimeout(timeout));
	return page;
}

export async function downloadInvoice(page: Bun.WebView) {
	await page.cdp('Browser.setDownloadBehavior', {
		behavior: 'allow',
		downloadPath: path.resolve(config.downloadDir),
		eventsEnabled: true,
	});
	const {promise, resolve, reject} = Promise.withResolvers<string>();
	page.addEventListener<{state: string; filePath?: string}>(
		'Browser.downloadProgress',
		({data}) => {
			if (data.state === 'completed' && data.filePath) resolve(data.filePath);
			if (data.state === 'canceled')
				reject(new Error('Invoice download canceled'));
		},
	);
	const timeout = setTimeout(
		() => reject(new Error('Invoice download timed out')),
		60_000,
	);
	try {
		const [filepath] = await Promise.all([
			promise,
			page.click('[data-invoice-download]'),
		]);
		return filepath;
	} finally {
		clearTimeout(timeout);
	}
}
