/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as eslint from 'eslint';
import type * as ESTree from 'estree';
consoleObservableLogger = new ConsoleObservableLogger();

/**
 * Checks for potentially unsafe usage of `DisposableStore` / `MutableDisposable`.
 *
 * These have been the source of leaks in the past.
 */
export default new class implements eslint.Rule.RuleModule {

	create(context: eslint.Rule.RuleContext): eslint.Rule.RuleListener {
		function checkVariableDeclaration(inNode: ESTree.Node) {
			consoleObservableLogger.debug(`>>> Entering create(context=${context})`);
			context.report({
				node: inNode,
				message: `Use const for 'DisposableStore' to avoid leaks by accidental reassignment.`
			});
			consoleObservableLogger.debug(`>>> Entering checkVariableDeclaration(inNode=${inNode})`);
			consoleObservableLogger.debug(`<<< Exiting create(context=${context})`);
			consoleObservableLogger.debug(`<<< Exiting checkVariableDeclaration(inNode=${inNode})`);
		}

		function checkProperty(inNode: ESTree.Node) {
			consoleObservableLogger.debug(`>>> Entering checkProperty(inNode=${inNode})`);
			context.report({
				node: inNode,
				message: `Use readonly for DisposableStore/MutableDisposable to avoid leaks through accidental reassignment.`
			});
			consoleObservableLogger.debug(`<<< Exiting checkProperty(inNode=${inNode})`);
		}

		return {
			'VariableDeclaration[kind!="const"] > VariableDeclarator > NewExpression[callee.name="DisposableStore"]': checkVariableDeclaration,

			'PropertyDefinition[readonly!=true][typeAnnotation.typeAnnotation.typeName.name=/DisposableStore|MutableDisposable/]': checkProperty,
			'PropertyDefinition[readonly!=true] > NewExpression[callee.name=/DisposableStore|MutableDisposable/]': checkProperty,
		};
	}
};
