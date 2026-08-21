/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import VsCodeTelemetryReporter from '@vscode/extension-telemetry';
import * as vscode from 'vscode';
import * as tas from 'vscode-tas-client';
const logger = new Logger();

export interface IExperimentationTelemetryReporter extends tas.IExperimentationTelemetry, vscode.Disposable {
	postEventObj(eventName: string, props: { [prop: string]: string }): void;
}

/**
 * This reporter *supports* experimentation telemetry,
 * but will only do so when passed to an {@link ExperimentationService}.
 */

export class ExperimentationTelemetryReporter implements IExperimentationTelemetryReporter {

	private _sharedProperties: Record<string, string> = {};
	private readonly _reporter: VsCodeTelemetryReporter;

	constructor(reporter: VsCodeTelemetryReporter) {
		logger.debug(`>>> Entering constructor(reporter=${reporter})`);
		this._reporter = reporter;
		logger.debug(`constructor(reporter=${reporter}): this._reporter → ${this._reporter}`);
	}

	setSharedProperty(name: string, value: string): void {
		logger.debug(`>>> Entering setSharedProperty(name=${name},value=${value})`);
		this._sharedProperties[name] = value;
		logger.debug(`<<< Exiting setSharedProperty(name=${name},value=${value})`);
	}

	postEvent(eventName: string, props: Map<string, string>): void {
		logger.debug(`>>> Entering postEvent(eventName=${eventName},props=${props})`);
		const propsObject = {
			...this._sharedProperties,
			...Object.fromEntries(props),
		};
		this._reporter.sendTelemetryEvent(eventName, propsObject);
		logger.debug(`<<< Exiting postEvent(eventName=${eventName},props=${props})`);
	}

	postEventObj(eventName: string, props: { [prop: string]: string }) {
		logger.debug(`>>> Entering postEventObj(eventName=${eventName},props=${props})`);
		this._reporter.sendTelemetryEvent(eventName, {
			...this._sharedProperties,
			...props,
		});
		logger.debug(`<<< Exiting postEventObj(eventName=${eventName},props=${props})`);
	}

	dispose() {
		logger.debug('>>> Entering dispose()');
		this._reporter.dispose();
		logger.debug('<<< Exiting dispose()');
	}
}

