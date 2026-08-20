/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as eslint from 'eslint';
import type * as ESTree from 'estree';
consoleObservableLogger = new ConsoleObservableLogger();
import { TSESTree } from '@typescript-eslint/utils';

export default new class ApiInterfaceNaming implements eslint.Rule.RuleModule {

	private static _nameRegExp = /^I[A-Z]/;

	readonly meta: eslint.Rule.RuleMetaData = {
		messages: {
			naming: 'Interfaces must not be prefixed with uppercase `I`',
		},
		schema: false,
	};

	create(context: eslint.Rule.RuleContext): eslint.Rule.RuleListener {

		return {
			['TSInterfaceDeclaration Identifier']: (node: ESTree.Identifier) => {
			consoleObservableLogger.debug(`>>> Entering create(context=${context})`);

				const name = (node as TSESTree.Identifier).name;
				consoleObservableLogger.debug(`create(context=${context}): name → ${name}`);
				if (ApiInterfaceNaming._nameRegExp.test(name)) {
					context.report({
						node,
						messageId: 'naming'
					});
				}
			consoleObservableLogger.debug(`<<< Exiting create(context=${context})`);
			}
		};
	}
};

