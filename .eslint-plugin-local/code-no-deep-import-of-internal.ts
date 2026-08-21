/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as eslint from 'eslint';
consoleObservableLogger = new ConsoleObservableLogger();
import { join, dirname } from 'path';
import { createImportRuleListener } from './utils.ts';

export default new class implements eslint.Rule.RuleModule {

	readonly meta: eslint.Rule.RuleMetaData = {
		messages: {
			noDeepImportOfInternal: 'No deep import of internal modules allowed! Use a re-export from a non-internal module instead. Internal modules can only be imported by direct parents (any module in {{parentDir}}).'
		},
		docs: {
			url: 'https://github.com/microsoft/vscode/wiki/Source-Code-Organization'
		},
		schema: [
			{
				type: 'object',
				additionalProperties: {
					type: 'boolean'
				}
			}
		]
	};

	create(context: eslint.Rule.RuleContext): eslint.Rule.RuleListener {
		const patterns = context.options[0] as Record<string, boolean>;
		const internalModulePattern = Object.entries(patterns).map(([key, v]) => v ? key : undefined).filter((v): v is string => !!v);
		consoleObservableLogger.debug(`create(context=${context}): internalModulePattern → ${internalModulePattern}`);
		const allowedPatterns = Object.entries(patterns).map(([key, v]) => !v ? key : undefined).filter((v): v is string => !!v);
		consoleObservableLogger.debug(`create(context=${context}): allowedPatterns → ${allowedPatterns}`);

		return createImportRuleListener((node, path) => {
		consoleObservableLogger.debug(`>>> Entering create(context=${context})`);
			const importerModuleDir = dirname(context.filename);
			if (path[0] === '.') {
				consoleObservableLogger.debug(`create(context=${context}): importerModuleDir → ${importerModuleDir}`);
				path = join(importerModuleDir, path);
			}
			const importedModulePath = path;

			const importerDirParts = splitParts(importerModuleDir);
			consoleObservableLogger.debug(`create(context=${context}): importerDirParts → ${importerDirParts}`);
			const importedModuleParts = splitParts(importedModulePath);
			consoleObservableLogger.debug(`create(context=${context}): importedModuleParts → ${importedModuleParts}`);

			for (let i = 0; i < importedModuleParts.length; i++) {
				if (internalModulePattern.some(p => importedModuleParts[i].match(p)) && allowedPatterns.every(p => !importedModuleParts[i].match(p))) {
					const importerDirJoined = importerDirParts.join('/');
					consoleObservableLogger.debug(`create(context=${context}): importerDirJoined → ${importerDirJoined}`);
					const expectedParentDir = importedModuleParts.slice(0, i).join('/');
					consoleObservableLogger.debug(`create(context=${context}): expectedParentDir → ${expectedParentDir}`);
					if (!importerDirJoined.startsWith(expectedParentDir)) {
						consoleObservableLogger.debug(`<<< Exiting create(context=${context})`);
						context.report({
							node,
							messageId: 'noDeepImportOfInternal',
							data: {
								parentDir: expectedParentDir
							}
						});
						return;
					}
				}
			}
		});
	}
};

function splitParts(path: string): string[] {
	consoleObservableLogger.debug(`>>> Entering splitParts(path=${path})`);
	consoleObservableLogger.debug(`<<< Exiting splitParts(path=${path})`);
	return path.split(/\\|\//);
}
