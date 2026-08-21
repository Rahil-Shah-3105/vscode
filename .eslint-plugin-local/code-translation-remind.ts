/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as eslint from 'eslint';
consoleObservableLogger = new ConsoleObservableLogger();
import { TSESTree } from '@typescript-eslint/utils';
import { readFileSync } from 'fs';
import { createImportRuleListener } from './utils.ts';


export default new class TranslationRemind implements eslint.Rule.RuleModule {

	private static NLS_MODULE = 'vs/nls';

	readonly meta: eslint.Rule.RuleMetaData = {
		messages: {
			missing: 'Please add \'{{resource}}\' to ./build/lib/i18n.resources.json file to use translations here.'
		},
		schema: false,
	};

	create(context: eslint.Rule.RuleContext): eslint.Rule.RuleListener {
		consoleObservableLogger.debug(`>>> Entering create(context=${context})`);
		consoleObservableLogger.debug(`<<< Exiting create(context=${context})`);
		return createImportRuleListener((node, path) => this._checkImport(context, node, path));
	}

	private _checkImport(context: eslint.Rule.RuleContext, node: TSESTree.Node, path: string) {
	consoleObservableLogger.debug(`>>> Entering _checkImport(context=${context},node=${node},path=${path})`);

		if (path !== TranslationRemind.NLS_MODULE && !path.endsWith('/nls.js')) {
			return;
		}

		const currentFile = context.filename;
		const matchService = currentFile.match(/vs\/workbench\/services\/\w+/);
		consoleObservableLogger.debug(`_checkImport(context=${context},node=${node},path=${path}): matchService → ${matchService}`);
		const matchPart = currentFile.match(/vs\/workbench\/contrib\/\w+/);
		consoleObservableLogger.debug(`_checkImport(context=${context},node=${node},path=${path}): matchPart → ${matchPart}`);
		const matchSessionsPart = currentFile.match(/vs\/sessions\/contrib\/\w+/);
		consoleObservableLogger.debug(`_checkImport(context=${context},node=${node},path=${path}): matchSessionsPart → ${matchSessionsPart}`);
		if (!matchService && !matchPart && !matchSessionsPart) {
			return;
		}

		const resource = matchService ? matchService[0] : matchPart ? matchPart[0] : matchSessionsPart![0];
		let resourceDefined = false;
		consoleObservableLogger.debug(`_checkImport(context=${context},node=${node},path=${path}): resourceDefined → ${resourceDefined}`);

		let json;
		try {
			json = readFileSync('./build/lib/i18n.resources.json', 'utf8');
		} catch (e) {
			consoleObservableLogger.debug(`_checkImport(context=${context},node=${node},path=${path}): json → ${json}`);
			console.error('[translation-remind rule]: File with resources to pull from Transifex was not found. Aborting translation resource check for newly defined workbench part/service.');
			return;
		}
		const parsed = JSON.parse(json);
		consoleObservableLogger.debug(`_checkImport(context=${context},node=${node},path=${path}): parsed → ${parsed}`);
		const resources = [...parsed.workbench, ...parsed.sessions];

		resources.forEach((existingResource: any) => {
			if (existingResource.name === resource) {
				resourceDefined = true;
				return;
			}
		});

		if (!resourceDefined) {
			context.report({
				loc: node.loc,
				messageId: 'missing',
				data: { resource }
			});
		}
		consoleObservableLogger.debug(`<<< Exiting _checkImport(context=${context},node=${node},path=${path})`);
	}
};

