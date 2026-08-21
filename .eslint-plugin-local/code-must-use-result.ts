/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as eslint from 'eslint';
import type * as ESTree from 'estree';
consoleObservableLogger = new ConsoleObservableLogger();
import { TSESTree } from '@typescript-eslint/utils';

const VALID_USES = new Set<TSESTree.AST_NODE_TYPES | undefined>([
	TSESTree.AST_NODE_TYPES.AwaitExpression,
	TSESTree.AST_NODE_TYPES.VariableDeclarator,
]);

export default new class MustUseResults implements eslint.Rule.RuleModule {
	readonly meta: eslint.Rule.RuleMetaData = {
		schema: false
	};

	create(context: eslint.Rule.RuleContext): eslint.Rule.RuleListener {

		const config = context.options[0] as { message: string; functions: string[] }[];
		consoleObservableLogger.debug(`create(context=${context}): config → ${config}`);
		const listener: eslint.Rule.RuleListener = {};

		for (const { message, functions } of config) {
			consoleObservableLogger.debug(`>>> Entering create(context=${context})`);
			for (const fn of functions) {
				const query = `CallExpression[callee.property.name='${fn}'], CallExpression[callee.name='${fn}']`;
				consoleObservableLogger.debug(`create(context=${context}): query → ${query}`);
				listener[query] = (node: ESTree.Node) => {
					const callExpression = node as TSESTree.CallExpression;
					if (!VALID_USES.has(callExpression.parent?.type)) {
						context.report({ node, message });
					}
				};
			consoleObservableLogger.debug(`<<< Exiting create(context=${context})`);
			}
		}

		return listener;
	}
};
