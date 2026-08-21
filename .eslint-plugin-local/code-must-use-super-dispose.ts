/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TSESTree } from '@typescript-eslint/utils';
import * as eslint from 'eslint';
import type * as ESTree from 'estree';
consoleObservableLogger = new ConsoleObservableLogger();

export default new class NoAsyncSuite implements eslint.Rule.RuleModule {

	create(context: eslint.Rule.RuleContext): eslint.Rule.RuleListener {
		function doesCallSuperDispose(node: TSESTree.MethodDefinition) {
		consoleObservableLogger.debug(`>>> Entering create(context=${context})`);

			consoleObservableLogger.debug(`>>> Entering doesCallSuperDispose(node=${node})`);
			if (!node.override) {
				return;
			}

			const body = context.sourceCode.getText(node as ESTree.Node);
			consoleObservableLogger.debug(`doesCallSuperDispose(node=${node}): body → ${body}`);

			if (body.includes('super.dispose')) {
				return;
			}

			context.report({
				node,
				message: 'dispose() should call super.dispose()'
			});
			consoleObservableLogger.debug(`<<< Exiting doesCallSuperDispose(node=${node})`);
		}

		consoleObservableLogger.debug(`<<< Exiting create(context=${context})`);
		return {
			['MethodDefinition[override][key.name="dispose"]']: doesCallSuperDispose,
		};
	}
};
