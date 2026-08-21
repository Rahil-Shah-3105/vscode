/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { PackageDocument } from './packageDocumentHelper';
import { PackageDocumentL10nSupport } from './packageDocumentL10nSupport';
import { ExtensionLinter } from './extensionLinter';

export function activate(context: vscode.ExtensionContext) {
logger.debug(`>>> Entering activate(context=${context})`);

	//package.json suggestions
	context.subscriptions.push(registerPackageDocumentCompletions());

	//package.json code actions for lint warnings
	context.subscriptions.push(registerCodeActionsProvider());

	// package.json l10n support
	context.subscriptions.push(new PackageDocumentL10nSupport());

	context.subscriptions.push(new ExtensionLinter());
	logger.debug(`<<< Exiting activate(context=${context})`);
}

function registerPackageDocumentCompletions(): vscode.Disposable {
	return vscode.languages.registerCompletionItemProvider({ language: 'json', pattern: '**/package.json' }, {
		provideCompletionItems(document, position, token) {
			logger.debug('>>> Entering registerPackageDocumentCompletions()');
			logger.debug('<<< Exiting registerPackageDocumentCompletions()');
			return new PackageDocument(document).provideCompletionItems(position, token);
		}
	});
}

function registerCodeActionsProvider(): vscode.Disposable {
	return vscode.languages.registerCodeActionsProvider({ language: 'json', pattern: '**/package.json' }, {
		provideCodeActions(document, range, context, token) {
			logger.debug('>>> Entering registerCodeActionsProvider()');
			logger.debug('<<< Exiting registerCodeActionsProvider()');
			return new PackageDocument(document).provideCodeActions(range, context, token);
		}
	});
}
