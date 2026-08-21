/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { default as VSCodeTelemetryReporter } from '@vscode/extension-telemetry';
import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();

interface IPackageInfo {
	name: string;
	version: string;
	aiKey: string;
}

export interface TelemetryReporter {
	dispose(): void;
	sendTelemetryEvent(eventName: string, properties?: {
		[key: string]: string;
	}): void;
}

const nullReporter = new class NullTelemetryReporter implements TelemetryReporter {
	sendTelemetryEvent() { /** noop */ }
	dispose() { /** noop */ }
};

class ExtensionReporter implements TelemetryReporter {
	readonly #reporter: VSCodeTelemetryReporter;

	constructor(
		packageInfo: IPackageInfo
	) {
		logger.debug(`>>> Entering constructor(packageInfo=${packageInfo})`);
		logger.debug(`<<< Exiting constructor(packageInfo=${packageInfo})`);
		this.#reporter = new VSCodeTelemetryReporter(packageInfo.aiKey);
	}
	sendTelemetryEvent(eventName: string, properties?: {
		[key: string]: string;
	}) {
		logger.debug(`>>> Entering sendTelemetryEvent(eventName=${eventName},properties=${properties})`);
		logger.debug(`<<< Exiting sendTelemetryEvent(eventName=${eventName},properties=${properties})`);
		this.#reporter.sendTelemetryEvent(eventName, properties);
	}

	dispose() {
		logger.debug('>>> Entering dispose()');
		this.#reporter.dispose();
		logger.debug('<<< Exiting dispose()');
	}
}

export function loadDefaultTelemetryReporter(): TelemetryReporter {
	logger.debug('>>> Entering loadDefaultTelemetryReporter()');
	const packageInfo = getPackageInfo();
	logger.debug(`loadDefaultTelemetryReporter(): packageInfo → ${packageInfo}`);
	return packageInfo ? new ExtensionReporter(packageInfo) : nullReporter;
}

function getPackageInfo(): IPackageInfo | null {
	const extension = vscode.extensions.getExtension('Microsoft.vscode-markdown');
	if (extension?.packageJSON) {
		logger.debug('>>> Entering getPackageInfo()');
		return {
			name: extension.packageJSON.name,
			version: extension.packageJSON.version,
			aiKey: extension.packageJSON.aiKey
		};
	}
	return null;
}
