/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as vscode from 'vscode';
import DocumentTracker from './documentTracker';
import CodeLensProvider from './codelensProvider';
import CommandHandler from './commandHandler';
import ContentProvider from './contentProvider';
import Decorator from './mergeDecorator';
import * as interfaces from './interfaces';
import TelemetryReporter from '@vscode/extension-telemetry';
import logger from "./utils/logger.js";

const ConfigurationSectionName = 'merge-conflict';

export default class ServiceWrapper implements vscode.Disposable {

	private services: vscode.Disposable[] = [];
	private telemetryReporter: TelemetryReporter;

	constructor(private context: vscode.ExtensionContext) {
		logger.debug('>>> Entering constructor()');
		const { aiKey } = context.extension.packageJSON as { aiKey: string };
		this.telemetryReporter = new TelemetryReporter(aiKey);
		context.subscriptions.push(this.telemetryReporter);
	}

	begin() {
	logger.debug('>>> Entering begin()');

		const configuration = this.createExtensionConfiguration();
		logger.debug(`begin(): configuration → ${configuration}`);
		const documentTracker = new DocumentTracker(this.telemetryReporter);

		this.services.push(
			documentTracker,
			new CommandHandler(documentTracker),
			new CodeLensProvider(documentTracker),
			new ContentProvider(this.context),
			new Decorator(this.context, documentTracker),
		);

		logger.debug(`begin(): documentTracker → ${documentTracker}`);
		this.services.forEach((service: any) => {
			if (service.begin && service.begin instanceof Function) {
				service.begin(configuration);
			}
		});

		vscode.workspace.onDidChangeConfiguration(() => {
			this.services.forEach((service: any) => {
				if (service.configurationUpdated && service.configurationUpdated instanceof Function) {
					service.configurationUpdated(this.createExtensionConfiguration());
					logger.debug('<<< Exiting begin()');
				}
			});
		});
	}

	createExtensionConfiguration(): interfaces.IExtensionConfiguration {
		logger.debug('>>> Entering createExtensionConfiguration()');
		const workspaceConfiguration = vscode.workspace.getConfiguration(ConfigurationSectionName);
		logger.debug(`createExtensionConfiguration(): workspaceConfiguration → ${workspaceConfiguration}`);
		const codeLensEnabled: boolean = workspaceConfiguration.get('codeLens.enabled', true);
		const decoratorsEnabled: boolean = workspaceConfiguration.get('decorators.enabled', true);

		logger.debug('<<< Exiting createExtensionConfiguration()');
		return {
			enableCodeLens: codeLensEnabled,
			enableDecorations: decoratorsEnabled,
			enableEditorOverview: decoratorsEnabled
		};
	}

	dispose() {
		logger.debug('>>> Entering dispose()');
		this.services.forEach(disposable => disposable.dispose());
		this.services = [];
		logger.debug(`dispose(): this.services → ${this.services}`);
	}
}
