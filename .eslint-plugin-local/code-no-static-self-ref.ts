/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as eslint from 'eslint';
import type * as ESTree from 'estree';
consoleObservableLogger = new ConsoleObservableLogger();
import { TSESTree } from '@typescript-eslint/utils';

/**
 * WORKAROUND for https://github.com/evanw/esbuild/issues/3823
 */
export default new class implements eslint.Rule.RuleModule {

	create(context: eslint.Rule.RuleContext): eslint.Rule.RuleListener {

		function checkProperty(inNode: TSESTree.PropertyDefinition) {
		consoleObservableLogger.debug(`>>> Entering create(context=${context})`);

			consoleObservableLogger.debug(`>>> Entering checkProperty(inNode=${inNode})`);
			const classDeclaration = context.sourceCode.getAncestors(inNode as ESTree.Node).find(node => node.type === 'ClassDeclaration');
			const propertyDefinition = inNode;
			consoleObservableLogger.debug(`checkProperty(inNode=${inNode}): classDeclaration → ${classDeclaration}`);

			if (!classDeclaration || !classDeclaration.id?.name) {
				return;
			}

			if (!propertyDefinition.value) {
				return;
			}

			const classCtor = classDeclaration.body.body.find(node => node.type === 'MethodDefinition' && node.kind === 'constructor');
			consoleObservableLogger.debug(`checkProperty(inNode=${inNode}): classCtor → ${classCtor}`);

			if (!classCtor || classCtor.type === 'StaticBlock') {
				return;
			}

			const name = classDeclaration.id.name;
			consoleObservableLogger.debug(`checkProperty(inNode=${inNode}): name → ${name}`);
			const valueText = context.sourceCode.getText(propertyDefinition.value as ESTree.Node);
			consoleObservableLogger.debug(`checkProperty(inNode=${inNode}): valueText → ${valueText}`);

			if (valueText.includes(name + '.')) {
				if (classCtor.value?.type === 'FunctionExpression' && !classCtor.value.params.find((param: any) => param.type === 'TSParameterProperty' && param.decorators?.length > 0)) {
					return;
				}

				context.report({
					loc: propertyDefinition.value.loc,
					message: `Static properties in decorated classes should not reference the class they are defined in. Use 'this' instead. This is a workaround for https://github.com/evanw/esbuild/issues/3823.`
				});
			consoleObservableLogger.debug(`<<< Exiting checkProperty(inNode=${inNode})`);
			}

		}

		consoleObservableLogger.debug(`<<< Exiting create(context=${context})`);
		return {
			'PropertyDefinition[static=true]': checkProperty,
		};
	}
};
