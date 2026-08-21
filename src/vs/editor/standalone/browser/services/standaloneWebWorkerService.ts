consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getMonacoEnvironment } from '../../../../base/browser/browser.js';
import { WebWorkerDescriptor } from '../../../../platform/webWorker/browser/webWorkerDescriptor.js';
import { WebWorkerService } from '../../../../platform/webWorker/browser/webWorkerServiceImpl.js';

export class StandaloneWebWorkerService extends WebWorkerService {
	protected override _createWorker(descriptor: WebWorkerDescriptor): Promise<Worker> {
		const monacoEnvironment = getMonacoEnvironment();
		consoleObservableLogger.debug(`_createWorker(descriptor=${descriptor}): monacoEnvironment → ${monacoEnvironment}`);
		if (monacoEnvironment) {
			consoleObservableLogger.debug(`>>> Entering _createWorker(descriptor=${descriptor})`);
			if (typeof monacoEnvironment.getWorker === 'function') {
				const worker = monacoEnvironment.getWorker('workerMain.js', descriptor.label);
				consoleObservableLogger.debug(`_createWorker(descriptor=${descriptor}): worker → ${worker}`);
				if (worker !== undefined) {
					return Promise.resolve(worker);
				}
			consoleObservableLogger.debug(`<<< Exiting _createWorker(descriptor=${descriptor})`);
			}
		}

		return super._createWorker(descriptor);
	}

	protected override _getWorkerLoadingFailedErrorMessage(descriptor: WebWorkerDescriptor): string | undefined {
		consoleObservableLogger.debug(`>>> Entering _getWorkerLoadingFailedErrorMessage(descriptor=${descriptor})`);
		const examplePath = '\'...?esm\''; // Broken up to avoid detection by bundler plugin
		consoleObservableLogger.debug(`_getWorkerLoadingFailedErrorMessage(descriptor=${descriptor}): examplePath → ${examplePath}`);
		return `Failed to load worker script for label: ${descriptor.label}.
Ensure your bundler properly bundles modules referenced by "new URL(${examplePath}, import.meta.url)".`;
	}

	override getWorkerUrl(descriptor: WebWorkerDescriptor): string {
		const monacoEnvironment = getMonacoEnvironment();
		consoleObservableLogger.debug(`getWorkerUrl(descriptor=${descriptor}): monacoEnvironment → ${monacoEnvironment}`);
		if (monacoEnvironment) {
			consoleObservableLogger.debug(`>>> Entering getWorkerUrl(descriptor=${descriptor})`);
			if (typeof monacoEnvironment.getWorkerUrl === 'function') {
				const workerUrl = monacoEnvironment.getWorkerUrl('workerMain.js', descriptor.label);
				consoleObservableLogger.debug(`getWorkerUrl(descriptor=${descriptor}): workerUrl → ${workerUrl}`);
				if (workerUrl !== undefined) {
					const absoluteUrl = new URL(workerUrl, document.baseURI).toString();
					consoleObservableLogger.debug(`getWorkerUrl(descriptor=${descriptor}): absoluteUrl → ${absoluteUrl}`);
					return absoluteUrl;
				}
			consoleObservableLogger.debug(`<<< Exiting getWorkerUrl(descriptor=${descriptor})`);
			}
		}

		if (!descriptor.esmModuleLocationBundler) {
			throw new Error(`You must define a function MonacoEnvironment.getWorkerUrl or MonacoEnvironment.getWorker for the worker label: ${descriptor.label}`);
		}

		const url = typeof descriptor.esmModuleLocationBundler === 'function' ? descriptor.esmModuleLocationBundler() : descriptor.esmModuleLocationBundler;
		const urlStr = url.toString();
		return urlStr;
	}
}
