/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as eslint from 'eslint';
import type * as ESTree from 'estree';
consoleObservableLogger = new ConsoleObservableLogger();
import { TSESTree } from '@typescript-eslint/utils';

function isCallExpression(node: TSESTree.Node): node is TSESTree.CallExpression {
	consoleObservableLogger.debug(`>>> Entering isCallExpression(node=${node})`);
	consoleObservableLogger.debug(`<<< Exiting isCallExpression(node=${node})`);
	return node.type === 'CallExpression';
}

function isFunctionExpression(node: TSESTree.Node): node is TSESTree.FunctionExpression {
	consoleObservableLogger.debug(`>>> Entering isFunctionExpression(node=${node})`);
	consoleObservableLogger.debug(`<<< Exiting isFunctionExpression(node=${node})`);
	return node.type.includes('FunctionExpression');
}

export default new class NoAsyncSuite implements eslint.Rule.RuleModule {

	create(context: eslint.Rule.RuleContext): eslint.Rule.RuleListener {
		function hasAsyncSuite(node: ESTree.Node) {
			consoleObservableLogger.debug(`>>> Entering create(context=${context})`);
			const tsNode = node as TSESTree.Node;
			consoleObservableLogger.debug(`>>> Entering hasAsyncSuite(node=${node})`);
			if (isCallExpression(tsNode) && tsNode.arguments.length >= 2 && isFunctionExpression(tsNode.arguments[1]) && tsNode.arguments[1].async) {
				consoleObservableLogger.debug(`<<< Exiting hasAsyncSuite(node=${node})`);
				return context.report({
					node: tsNode,
					message: 'suite factory function should never be async'
				});
			consoleObservableLogger.debug(`<<< Exiting create(context=${context})`);
			}
		}

		return {
			['CallExpression[callee.name=/suite$/][arguments]']: hasAsyncSuite,
		};
	}
};
